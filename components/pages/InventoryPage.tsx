'use client';

import { AlertTriangle, Plus } from 'lucide-react';
import { useState } from 'react';
import { addProduct, adjustStock, validateProduct, type ProductInput } from '../../lib/domain/actions';
import type { Product } from '../../lib/domain/types';
import { formatINR, formatWhen, qtyLabel } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, TextField } from '../ui/Field';
import { Page, PageHeader, Panel } from '../ui/Layout';
import { SearchBox } from '../ui/SearchBox';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';
import { WarehouseDigitalTwin } from '../three/WarehouseDigitalTwin';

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

  return (
    <Page>
      <PageHeader eyebrow="PRODUCT CATALOGUE" title="Inventory" detail="Stock on hand, clearly counted. Dispatch deducts stock; refused goods return to it." actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add product</Button>} />
      <WarehouseDigitalTwin
        products={state.products}
        activeOrdersCount={activeOrders}
        eyebrow="3D Inventory Visualization"
        title="Interactive Storage Rack Bays"
        selectedProductId={openId}
        onSelectProduct={(p) => setOpenId(p.id)}
        compact
      />
      <Panel flush>
        <div className="toolbar">
          <Tabs label="Stock filter" value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'All products', count: state.products.length }, { id: 'low', label: 'Low stock', count: low.length }]} />
          <SearchBox value={q} onChange={setQ} label="Search inventory" placeholder="Search name, SKU or category" />
        </div>
        {rows.length === 0 ? (
          <EmptyState kind={q ? 'search' : 'inventory'} title={q ? 'No matching products' : 'No low-stock products'} detail={q ? 'Try another name, SKU or category.' : 'Every product is above its reorder level.'} />
        ) : (
          <div className="table-wrap">
            <table className="table table-cards">
              <thead>
                <tr><th>Product</th><th>Category</th><th className="num-col">Price</th><th className="num-col">Available</th><th>Status</th><th className="sr-only">Details</th></tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const lowStock = p.stock < p.reorderLevel;
                  return (
                    <tr key={p.id}>
                      <td data-label="Product"><b>{p.name}</b><small className="mono">{p.sku} · per {p.unit}</small></td>
                      <td data-label="Category">{p.category}</td>
                      <td data-label="Price" className="num-col num">{formatINR(p.price)}</td>
                      <td data-label="Available" className="num-col num"><b>{p.stock}</b> <small>{p.unit}s</small></td>
                      <td data-label="Status"><Badge tone={p.stock === 0 ? 'bad' : lowStock ? 'warn' : 'good'}>{p.stock === 0 ? 'Out of stock' : lowStock ? 'Low stock' : 'In stock'}</Badge></td>
                      <td className="go-col"><Button size="sm" variant="secondary" onClick={() => setOpenId(p.id)}>Manage</Button></td>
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
  const input = (): ProductInput => ({ name: f.name, sku: f.sku, unit: f.unit, category: f.category, price: Number(f.price), stock: Number(f.stock), reorderLevel: Number(f.reorderLevel) });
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
    <Dialog open={open} onClose={onClose} title="Add a product" eyebrow="NEW PRODUCT" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="add-product">Add product</Button></>}>
      <form id="add-product" onSubmit={submit} className="form-grid" noValidate>
        <TextField label="Product name" value={f.name} onChange={set('name')} error={errors.name} data-autofocus className="span-2" />
        <TextField label="SKU" value={f.sku} onChange={set('sku')} error={errors.sku} hint="For example SUR-1K" />
        <TextField label="Category" value={f.category} onChange={set('category')} hint="For example Home care" />
        <SelectField label="Sold by" value={f.unit} onChange={set('unit')} error={errors.unit}>
          {['carton', 'bag', 'tin', 'case', 'box', 'packet'].map((u) => <option key={u}>{u}</option>)}
        </SelectField>
        <TextField label="Selling price (₹)" inputMode="numeric" value={f.price} onChange={set('price')} error={errors.price} />
        <TextField label="Opening stock" inputMode="numeric" value={f.stock} onChange={set('stock')} error={errors.stock} />
        <TextField label="Reorder level" inputMode="numeric" value={f.reorderLevel} onChange={set('reorderLevel')} error={errors.reorderLevel} hint="Warn when stock falls below this" />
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
    <Dialog open={Boolean(product)} onClose={onClose} title={product?.name ?? 'Product'} eyebrow={product ? `${product.sku} · ${product.category.toUpperCase()}` : ''} variant="drawer">
      {product && (
        <>
          <dl className="facts">
            <div><dt>On hand</dt><dd className="num big">{qtyLabel(product.stock, product.unit)}</dd></div>
            <div><dt>Selling price</dt><dd className="num">{formatINR(product.price)}</dd></div>
            <div><dt>Reorder level</dt><dd className="num">{product.reorderLevel}</dd></div>
          </dl>
          {product.stock < product.reorderLevel && <p className="inline-alert warn"><AlertTriangle size={15} aria-hidden /> Below reorder level — consider restocking.</p>}
          <form onSubmit={submit} className="stack" noValidate>
            <h3 className="sub">Adjust stock</h3>
            <TextField label="Change (use − to remove)" inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value.replace(/[^\d-]/g, ''))} hint="For example 50 for purchase received, -2 for damaged" />
            <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Purchase received" />
            {err && <p className="field-error" role="alert">{err}</p>}
            <Button variant="primary" type="submit">Save adjustment</Button>
          </form>
          <h3 className="sub">Recent movements</h3>
          {moves.length === 0 ? <p className="muted">No stock movements recorded yet.</p> : (
            <ul className="moves">
              {moves.map((m) => (
                <li key={m.id}><b className={`num ${m.delta > 0 ? 'pos' : 'neg'}`}>{m.delta > 0 ? '+' : '−'}{Math.abs(m.delta)}</b><span>{m.reason}<small>{m.by} · {formatWhen(m.at)}</small></span></li>
              ))}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
