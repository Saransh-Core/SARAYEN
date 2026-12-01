'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Boxes, CheckCircle2, ClipboardList, Package, RefreshCw, Store } from 'lucide-react';
import { formatINR, formatWhen } from '../../lib/format';
import type { Role } from '../../lib/domain/types';
import { useRole } from '../shell/RoleContext';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { Metric, Page, PageHeader, Panel } from '../ui/Layout';
import { SearchBox } from '../ui/SearchBox';
import { SelectField, Stepper } from '../ui/Field';
import { StatusBadge } from '../ui/Badge';

type LocalMembership = { distributor_id: string; role: Role; retailer_id: string | null };
type ProductRow = { id: string; sku: string; name: string; unit: string; category: string; price_per_unit: number; on_hand: number | null; reserved: number | null; reorder_level: number | null; available: number | null };
type RetailerRow = { id: string; name: string; area: string; city: string; contact: string | null; salesman_user_id: string | null };
type OrderRow = { id: string; order_number: number; retailer_id: string; retailer_name: string; retailer_area: string; channel: 'distributor' | 'salesman' | 'retailer'; status: 'confirmed' | 'packing' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled'; subtotal: number; created_at: string; lines: Array<{ product_id: string; name: string; unit: string; quantity: number; unit_price: number; line_total: number }> };
type Resource = 'catalog' | 'inventory' | 'retailers' | 'orders';

function useLocalRows<T>(resource: Resource) {
  const role = useRole();
  const [rows, setRows] = useState<T[]>([]);
  const [membership, setMembership] = useState<LocalMembership | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError('');
      try {
        const sessionResponse = await fetch('/api/local/session', { signal: controller.signal });
        if (!sessionResponse.ok) throw new Error(sessionResponse.status === 401 ? 'Sign in to view this PostgreSQL workspace.' : 'Could not validate your session.');
        const session = await sessionResponse.json() as { memberships: LocalMembership[] };
        const active = session.memberships.find((item) => item.role === role);
        if (!active) throw new Error(`This account has no ${role} membership.`);
        setMembership(active);
        const query = new URLSearchParams({ resource, distributor_id: active.distributor_id });
        const response = await fetch(`/api/local/distribution?${query}`, { signal: controller.signal });
        const data = await response.json() as { rows?: T[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? 'Could not load PostgreSQL records.');
        setRows(data.rows ?? []);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load PostgreSQL records.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [resource, role, reload]);
  return { rows, membership, loading, error, refresh: () => setReload((value) => value + 1) };
}

export function PostgresOrderBuilder() {
  const role = useRole();
  const catalog = useLocalRows<ProductRow>('catalog');
  const retailers = useLocalRows<RetailerRow>('retailers');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [retailerId, setRetailerId] = useState('');
  const [review, setReview] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [requestId, setRequestId] = useState('');
  const [error, setError] = useState('');
  const [placedId, setPlacedId] = useState('');
  const [q, setQ] = useState('');
  const isSalesman = role === 'salesman' || role === 'distributor';
  const activeRetailer = role === 'retailer' ? catalog.membership?.retailer_id ?? '' : retailerId;
  const products = catalog.rows.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(q.trim().toLowerCase()));
  const lines = catalog.rows.filter((p) => (cart[p.id] ?? 0) > 0);
  const total = lines.reduce((sum, product) => sum + product.price_per_unit * cart[product.id], 0);
  const busy = catalog.loading || retailers.loading;

  function setQuantity(productId: string, quantity: number) {
    setCart((current) => ({ ...current, [productId]: quantity }));
    setRequestId(''); setError('');
  }

  async function confirm() {
    if (placing || !activeRetailer || !lines.length) return;
    const idempotencyKey = requestId || crypto.randomUUID();
    setRequestId(idempotencyKey); setPlacing(true); setError('');
    try {
      const response = await fetch('/api/local/orders/confirm', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          distributor_id: catalog.membership?.distributor_id,
          retailer_id: activeRetailer,
          request_id: idempotencyKey,
          lines: lines.map((product) => ({ product_id: product.id, quantity: cart[product.id] })),
        }),
      });
      const result = await response.json() as { order_id?: string; error?: string };
      if (!response.ok || !result.order_id) throw new Error(result.error ?? 'Order could not be confirmed.');
      setPlacedId(result.order_id); setCart({}); setRequestId(''); setReview(false);
      catalog.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Order could not be confirmed. Your retry will use the same request key.');
    } finally { setPlacing(false); }
  }

  if (placedId) return <Page><div className="success-card"><span className="success-mark"><CheckCircle2 size={34} aria-hidden /></span><div className="eyebrow">ORDER CONFIRMED · LOCAL POSTGRESQL</div><h1 className="display"><span className="mono-title">{placedId}</span> is saved.</h1><p className="lede">The distributor can see the order. Available stock has been reserved in PostgreSQL.</p><div className="action-row center"><Button variant="primary" href={`/${role}/orders`}>View orders</Button><Button variant="secondary" onClick={() => setPlacedId('')}>Start another order</Button></div></div></Page>;

  const retailer = retailers.rows.find((item) => item.id === activeRetailer);
  return <Page className="builder-page">
    <PageHeader eyebrow="LOCAL POSTGRESQL · ORDER ENTRY" title={role === 'retailer' ? <>Shop the <em>catalogue</em></> : 'Book an order'} detail={role === 'retailer' ? 'Choose products and confirm. Stock is checked and reserved when the order is confirmed.' : 'Choose an assigned retailer, review the database-priced order, then confirm to reserve stock.'} />
    {busy ? <p className="muted" role="status">Loading the PostgreSQL catalogue…</p> : catalog.error || retailers.error ? <p className="inline-alert warn" role="alert">{catalog.error || retailers.error}</p> : <div className="pg-order-layout">
      <section className="pg-order-main">
        {isSalesman && <SelectField label="Order for" value={retailerId} onChange={(event) => { setRetailerId(event.target.value); setRequestId(''); }}>
          <option value="">Choose a retailer…</option>{retailers.rows.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.area}</option>)}
        </SelectField>}
        {role === 'retailer' && <p className="inline-alert info"><Store size={15} aria-hidden /> Ordering for your linked retailer account.</p>}
        <div className="toolbar plain"><SearchBox value={q} onChange={setQ} label="Search products" placeholder="Search product or SKU" /></div>
        {products.length ? <ul className="pg-product-list">{products.map((product) => {
          const qty = cart[product.id] ?? 0;
          const max = product.available === null ? 1_000_000 : Math.max(0, product.available);
          return <li key={product.id}>
            <div className="product-art" aria-hidden><Package size={24} strokeWidth={1.4} /></div>
            <div className="pg-product-detail"><small>{product.sku} · per {product.unit}</small><h2>{product.name}</h2><b className="num">{formatINR(product.price_per_unit)}</b><small>{product.available === null ? 'Availability checked at confirmation' : `${product.available} ${product.unit}s available`}</small></div>
            <Stepper label={product.name} value={qty} min={0} max={max} onChange={(next) => setQuantity(product.id, next)} />
          </li>;
        })}</ul> : <EmptyState kind="search" title="No products found" detail="Try a product name or SKU." />}
      </section>
      <aside className="pg-order-cart"><h2>{retailer?.name ?? (role === 'retailer' ? 'Your order' : 'Order summary')}</h2>
        {lines.length ? <ul>{lines.map((product) => <li key={product.id}><span><b>{product.name}</b><small>{cart[product.id]} × {formatINR(product.price_per_unit)}</small></span><b className="num">{formatINR(cart[product.id] * product.price_per_unit)}</b></li>)}</ul> : <p className="muted">Choose products to build an order.</p>}
        <div className="pg-order-total"><span>Estimated total</span><b className="num">{formatINR(total)}</b></div>
        <Button variant="primary" className="block" disabled={!lines.length || !activeRetailer} onClick={() => { setError(''); setReview(true); }}>Review order</Button>
        {!activeRetailer && <small className="muted">Choose a retailer first.</small>}
        <small className="muted">Prices and quantities are validated by PostgreSQL when you confirm.</small>
      </aside>
    </div>}
    <Dialog open={review} onClose={() => { if (!placing) setReview(false); }} title={`Confirm order${retailer ? ` for ${retailer.name}` : ''}`} eyebrow="DATABASE ORDER REVIEW" footer={<><Button variant="ghost" disabled={placing} onClick={() => setReview(false)}>Keep editing</Button><Button variant="primary" loading={placing} onClick={confirm}>Confirm and reserve</Button></>}>
      <ul className="review-lines">{lines.map((product) => <li key={product.id}><span><b>{product.name}</b><small>{cart[product.id]} × {formatINR(product.price_per_unit)}</small></span><b className="num">{formatINR(cart[product.id] * product.price_per_unit)}</b></li>)}</ul>
      <div className="review-total"><span>Order total</span><b className="num">{formatINR(total)}</b></div>
      <p className="muted">Confirming writes the order and reserves stock atomically. PostgreSQL checks the current price, retailer access and stock before saving.</p>
      {error && <p className="inline-alert warn" role="alert">{error} Retry keeps the same request key, so a saved order cannot be duplicated.</p>}
    </Dialog>
  </Page>;
}

export function PostgresOrdersPage() {
  const role = useRole();
  const { rows, loading, error, refresh } = useLocalRows<OrderRow>('orders');
  const [q, setQ] = useState('');
  const filtered = rows.filter((order) => `${order.order_number} ${order.retailer_name} ${order.lines.map((line) => line.name).join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  return <Page><PageHeader eyebrow="POSTGRESQL ORDER BOOK" title={role === 'retailer' ? 'Your orders' : 'Orders'} detail={role === 'distributor' ? 'Confirmed orders from the distributor database, including the quantities reserved.' : 'Orders visible to your signed-in role and retailer assignments.'} actions={<Button variant="secondary" icon={<RefreshCw size={15} />} onClick={refresh}>Refresh</Button>} />
    <Panel flush><div className="toolbar"><SearchBox value={q} onChange={setQ} label="Search orders" placeholder="Retailer, order or product" /></div>
      {loading ? <p className="muted pg-loading" role="status">Loading PostgreSQL orders…</p> : error ? <p className="inline-alert warn" role="alert">{error}</p> : filtered.length ? <div className="table-wrap"><table className="table table-cards"><thead><tr><th>Order</th>{role !== 'retailer' && <th>Retailer</th>}<th>Products</th><th>Confirmed</th><th className="num-col">Order total</th><th>Status</th></tr></thead><tbody>{filtered.map((order) => <tr key={order.id}><td data-label="Order"><b className="mono">#{order.order_number}</b><small>{order.id.slice(0, 8)}</small></td>{role !== 'retailer' && <td data-label="Retailer"><b>{order.retailer_name}</b><small>{order.retailer_area}</small></td>}<td data-label="Products">{order.lines.map((line) => `${line.name} × ${line.quantity}`).join(', ')}</td><td data-label="Confirmed">{formatWhen(order.created_at)}</td><td data-label="Order total" className="num-col"><b className="num">{formatINR(order.subtotal)}</b><small>Database total</small></td><td data-label="Status"><StatusBadge status={order.status} /></td></tr>)}</tbody></table></div> : <EmptyState kind={q ? 'search' : 'orders'} title={q ? 'No matching orders' : 'No database orders yet'} detail={q ? 'Try a retailer or product name.' : 'Confirmed PostgreSQL orders will appear here.'} />}
    </Panel>
  </Page>;
}

export function PostgresInventoryPage() {
  const { rows, loading, error } = useLocalRows<ProductRow>('inventory');
  const [q, setQ] = useState('');
  const filtered = rows.filter((product) => `${product.name} ${product.sku} ${product.category}`.toLowerCase().includes(q.toLowerCase()));
  const lowStock = rows.filter((product) => product.available !== null && product.reorder_level !== null && product.available < product.reorder_level).length;
  return <Page><PageHeader eyebrow="POSTGRESQL CATALOGUE" title="Inventory" detail="On-hand, reserved and available quantities read from the local database." />{!loading && !error && <div className="metric-grid"><Metric icon={<Boxes size={17} />} label="Products" value={rows.length} /><Metric icon={<AlertTriangle size={17} />} label="Low stock" value={lowStock} note="Available below reorder level" /></div>}
    <Panel flush><div className="toolbar"><SearchBox value={q} onChange={setQ} label="Search inventory" placeholder="Product or SKU" /></div>
      {loading ? <p className="muted pg-loading" role="status">Loading inventory…</p> : error ? <p className="inline-alert warn" role="alert">{error}</p> : filtered.length ? <div className="table-wrap"><table className="table table-cards"><thead><tr><th>Product</th><th>Unit price</th><th className="num-col">On hand</th><th className="num-col">Reserved</th><th className="num-col">Available</th></tr></thead><tbody>{filtered.map((product) => <tr key={product.id}><td data-label="Product"><b>{product.name}</b><small>{product.sku} · {product.category}</small></td><td data-label="Unit price" className="num">{formatINR(product.price_per_unit)}</td><td data-label="On hand" className="num-col num">{product.on_hand}</td><td data-label="Reserved" className="num-col num">{product.reserved}</td><td data-label="Available" className="num-col num"><b>{product.available}</b></td></tr>)}</tbody></table></div> : <EmptyState kind="inventory" title="No catalogue records" detail="Product and inventory setup is an administrator task in this milestone." />}
    </Panel>
  </Page>;
}

export function PostgresRetailersPage() {
  const role = useRole();
  const { rows, loading, error } = useLocalRows<RetailerRow>('retailers');
  const [q, setQ] = useState('');
  const filtered = rows.filter((retailer) => `${retailer.name} ${retailer.area} ${retailer.city}`.toLowerCase().includes(q.toLowerCase()));
  return <Page><PageHeader eyebrow="POSTGRESQL ACCOUNTS" title={role === 'salesman' ? 'Your route' : 'Retailers'} detail="Retailer records are filtered by your database membership and assignments." />
    <Panel flush><div className="toolbar"><SearchBox value={q} onChange={setQ} label="Search retailers" placeholder="Shop, area or city" /></div>
      {loading ? <p className="muted pg-loading" role="status">Loading retailer records…</p> : error ? <p className="inline-alert warn" role="alert">{error}</p> : filtered.length ? <div className="table-wrap"><table className="table table-cards"><thead><tr><th>Retailer</th><th>Area</th><th>City</th><th>Contact</th></tr></thead><tbody>{filtered.map((retailer) => <tr key={retailer.id}><td data-label="Retailer"><b>{retailer.name}</b></td><td data-label="Area">{retailer.area || '—'}</td><td data-label="City">{retailer.city || '—'}</td><td data-label="Contact">{retailer.contact || 'Not recorded'}</td></tr>)}</tbody></table></div> : <EmptyState kind="retailers" title="No retailer records" detail="Retailer setup is managed by a database administrator for this milestone." />}
    </Panel>
  </Page>;
}

export function PostgresOverview() {
  const role = useRole();
  const orders = useLocalRows<OrderRow>('orders');
  const inventory = useLocalRows<ProductRow>('inventory');
  const pending = orders.rows.filter((order) => ['confirmed', 'packing', 'ready'].includes(order.status)).length;
  const reserved = inventory.rows.reduce((sum, product) => sum + (product.reserved ?? 0), 0);
  return <Page><PageHeader eyebrow="LOCAL POSTGRESQL" title="Workspace overview" detail="This view shows persistent records only. Demo session data is not mixed into this workspace." actions={<Button variant="secondary" href={`/${role}/${role === 'salesman' ? 'order-entry' : role === 'retailer' ? 'catalog' : 'orders'}`}>{role === 'salesman' || role === 'retailer' ? 'Create an order' : 'View orders'}</Button>} />
    {orders.error || inventory.error ? <p className="inline-alert warn" role="alert">{orders.error || inventory.error}</p> : orders.loading || inventory.loading ? <p className="muted pg-loading" role="status">Loading database summary…</p> : <div className="metric-grid"><Metric icon={<ClipboardList size={17} />} label="Database orders" value={orders.rows.length} note="Visible to your membership" /><Metric icon={<ClipboardList size={17} />} label="Open orders" value={pending} note="Confirmed through delivery assignment" />{role !== 'retailer' && <Metric icon={<Boxes size={17} />} label="Units reserved" value={reserved} note="Released on dispatch or cancellation" />}</div>}
    <Panel><h2>Persistent records</h2><p className="muted">Orders are confirmed in PostgreSQL. Stock reservation is atomic and retries use an idempotency key.</p><div className="action-row"><Button variant="primary" href={`/${role}/orders`}>Open order book</Button>{role === 'distributor' && <Button variant="secondary" href="/distributor/inventory">Review inventory</Button>}</div></Panel>
  </Page>;
}

export function PostgresNotConnected({ page }: { page: string }) {
  return <Page><PageHeader eyebrow="POSTGRESQL MODE" title="This workflow is not connected yet" detail={`“${page}” still belongs to the selectable demo workflow. No demo records are shown in PostgreSQL mode.`} /><Panel><p className="muted">To use the full fictional demo, set <code>NEXT_PUBLIC_DATA_MODE=demo</code> in <code>.env.local</code> and restart Next.js.</p><Link href="/workspace" className="btn btn-secondary">Return to authenticated workspace</Link></Panel></Page>;
}
