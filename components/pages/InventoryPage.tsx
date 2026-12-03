'use client';

import { AlertTriangle, Boxes, Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { addProduct, adjustStock, validateProduct, type ProductInput } from '../../lib/domain/actions';
import type { Product } from '../../lib/domain/types';
import { formatINR, formatINRCompact, formatWhen, qtyLabel } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { WarehouseDigitalTwin } from '../three/WarehouseDigitalTwin';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, TextField } from '../ui/Field';
import { Metric, Page, PageHeader, Panel, Stagger } from '../ui/Layout';
import { SearchBox } from '../ui/SearchBox';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';

const BLANK = { name: '', sku: '', unit: 'carton', category: '', price: '', stock: '0', reorderLevel: '10' };

export function InventoryPage() {
  const { state } = useDemo();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'all' | 'low'>('all');
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const low = state.products.filter((p) => p.stock < p.reorderLevel);
  const rows = (tab === 'low' ? low : state.products).filter((p) => (p.name + p.sku + p.category).toLowerCase().includes(q.toLowerCase()));
  const open = state.products.find((p) => p.id === openId) ?? null;
  const activeOrders = state.orders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length;
  const totalValue = state.products.reduce((s, p) => s + p.stock * p.price, 0);
  const totalUnits = state.products.reduce((s, p) => s + p.stock, 0);

  return (
    <Page>
      <PageHeader
        eyebrow="Godown stock"
        title="Check and correct stock"
        detail="Live count of every item in your warehouse. Stock deducts automatically when an order is dispatched, and returns if goods are refused."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
            Add product
          </Button>
        }
      />

      <Stagger className="metric-grid three" gap={0.05}>
        <Metric icon={<Boxes size={17} />} label="Total stock units" value={totalUnits} note={`${state.products.length} active products`} />
        <Metric icon={<Wallet size={17} />} label="Total stock value" value={totalValue} format={formatINRCompact} note="At current selling rates" />
        <Metric
          icon={<AlertTriangle size={17} />}
          label="Items running low"
          value={low.length}
          note={low.length ? 'Below reorder level' : 'All products stocked well'}
          tone={low.length > 0 ? 'warn' : 'default'}
        />
      </Stagger>

      <WarehouseDigitalTwin
        products={state.products}
        activeOrdersCount={activeOrders}
        eyebrow="3D Godown Layout"
        title="Click any storage rack to inspect or update stock"
        selectedProductId={openId}
        onSelectProduct={(p) => setOpenId(p.id)}
        compact
      />

      <Panel flush>
        <div className="toolbar">
          <Tabs
            label="Stock filter"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'all', label: 'All products', count: state.products.length },
              { id: 'low', label: 'Running low', count: low.length },
            ]}
          />
          <SearchBox value={q} onChange={setQ} label="Search inventory" placeholder="Search product name, SKU or category" />
        </div>
        {rows.length === 0 ? (
          <EmptyState
            kind={q ? 'search' : 'inventory'}
            title={q ? 'No matching products' : 'No low-stock products'}
            detail={q ? 'Try another name, SKU or category.' : 'Every product is above its reorder level.'}
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-cards">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th className="num-col">Rate</th>
                  <th className="num-col">Available</th>
                  <th className="num-col">Stock value</th>
                  <th>Status</th>
                  <th className="sr-only">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const lowStock = p.stock < p.reorderLevel;
                  return (
                    <tr key={p.id}>
                      <td data-label="Product">
                        <b>{p.name}</b>
                        <small className="mono">
                          {p.sku} · per {p.unit}
                        </small>
                      </td>
                      <td data-label="Category">{p.category}</td>
                      <td data-label="Rate" className="num-col num">
                        {formatINR(p.price)}
                      </td>
                      <td data-label="Available" className="num-col num">
                        <b>{p.stock}</b> <small>{p.unit}s</small>
                      </td>
                      <td data-label="Stock value" className="num-col num">
                        {formatINR(p.stock * p.price)}
                      </td>
                      <td data-label="Status">
                        <Badge tone={p.stock === 0 ? 'bad' : lowStock ? 'warn' : 'good'}>
                          {p.stock === 0 ? 'Out of stock' : lowStock ? 'Low stock' : 'In stock'}
                        </Badge>
                      </td>
                      <td className="go-col">
                        <Button size="sm" variant="secondary" onClick={() => setOpenId(p.id)}>
                          Update stock
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <AddProduct open={adding} onClose={() => setAdding(false)} />
      <ProductDrawer product={open} onClose={() => setOpenId(null)} />
    </Page>
  );
}

function AddProduct({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, run } = useDemo();
  const toast = useToast();
  const [f, setF] = useState(BLANK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const input = (): ProductInput => ({
    name: f.name,
    sku: f.sku,
    unit: f.unit,
    category: f.category,
    price: Number(f.price),
    stock: Number(f.stock),
    reorderLevel: Number(f.reorderLevel),
  });
  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateProduct(input(), state.products);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const r = run((s) => addProduct(s, input(), PERSONAS.distributor.name));
    if (!r.ok) return toast.error('Could not add product', r.error);
    toast.success('Product added', `${f.name} is now in your catalogue.`);
    setF(BLANK);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a new product"
      eyebrow="Catalogue"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="add-product">
            Add product
          </Button>
        </>
      }
    >
      <form id="add-product" onSubmit={submit} className="form-grid" noValidate>
        <TextField label="Product name" value={f.name} onChange={set('name')} error={errors.name} data-autofocus className="span-2" />
        <TextField label="SKU code" value={f.sku} onChange={set('sku')} error={errors.sku} hint="For example SUR-1K" />
        <TextField label="Category" value={f.category} onChange={set('category')} hint="For example Staples or Edible oil" />
        <SelectField label="Sold by" value={f.unit} onChange={set('unit')} error={errors.unit}>
          {['carton', 'bag', 'tin', 'case', 'box', 'packet'].map((u) => (
            <option key={u}>{u}</option>
          ))}
        </SelectField>
        <TextField label="Selling rate (₹)" inputMode="numeric" value={f.price} onChange={set('price')} error={errors.price} />
        <TextField label="Opening stock" inputMode="numeric" value={f.stock} onChange={set('stock')} error={errors.stock} />
        <TextField label="Low-stock alert level" inputMode="numeric" value={f.reorderLevel} onChange={set('reorderLevel')} error={errors.reorderLevel} hint="Warn when stock falls below this" />
      </form>
    </Dialog>
  );
}

function ProductDrawer({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { state, run } = useDemo();
  const toast = useToast();
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const moves = product ? state.movements.filter((m) => m.productId === product.id).slice(0, 6) : [];
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    const n = Number(delta);
    const r = run((s) => adjustStock(s, product.id, n, reason, PERSONAS.distributor.name));
    if (!r.ok) return setErr(r.error);
    setErr('');
    toast.success('Stock updated', `${product.name}: ${n > 0 ? '+' : ''}${n}`);
    setDelta('');
    setReason('');
  };
  return (
    <Dialog open={Boolean(product)} onClose={onClose} title={product?.name ?? 'Product'} eyebrow={product ? `${product.sku} · ${product.category}` : ''} variant="drawer">
      {product && (
        <>
          <dl className="facts">
            <div>
              <dt>Available now</dt>
              <dd className="num big">{qtyLabel(product.stock, product.unit)}</dd>
            </div>
            <div>
              <dt>Rate</dt>
              <dd className="num">{formatINR(product.price)}</dd>
            </div>
            <div>
              <dt>Stock value</dt>
              <dd className="num">{formatINR(product.stock * product.price)}</dd>
            </div>
          </dl>
          {product.stock < product.reorderLevel && (
            <p className="inline-alert warn">
              <AlertTriangle size={15} aria-hidden /> Stock is below your reorder level of {product.reorderLevel}.
            </p>
          )}
          <form onSubmit={submit} className="stack" noValidate>
            <h3 className="sub">Add or remove stock</h3>
            <TextField
              label="Quantity change (use − to deduct)"
              inputMode="numeric"
              value={delta}
              onChange={(e) => setDelta(e.target.value.replace(/[^\d-]/g, ''))}
              hint="For example: 50 for new stock received, or -2 for damaged cartons"
            />
            <TextField label="Reason for change" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="New supplier stock received" />
            {err && (
              <p className="field-error" role="alert">
                {err}
              </p>
            )}
            <Button variant="primary" type="submit">
              Save stock update
            </Button>
          </form>
          <h3 className="sub">Recent stock history</h3>
          {moves.length === 0 ? (
            <p className="muted">No stock changes recorded yet.</p>
          ) : (
            <ul className="moves">
              {moves.map((m) => (
                <li key={m.id}>
                  <b className={`num ${m.delta > 0 ? 'pos' : 'neg'}`}>
                    {m.delta > 0 ? '+' : '−'}
                    {Math.abs(m.delta)}
                  </b>
                  <span>
                    {m.reason}
                    <small>
                      {m.by} · {formatWhen(m.at)}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
