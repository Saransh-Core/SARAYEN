'use client';

import { ArrowRight, Plus, Store } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { addRetailer, validateRetailer, type RetailerInput } from '../../lib/domain/actions';
import { retailerLedger } from '../../lib/domain/invoice';
import { ordersForRole, retailersForRole } from '../../lib/domain/selectors';
import { formatINR, formatWhen } from '../../lib/format';
import { SALESPEOPLE } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Badge, StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, TextField } from '../ui/Field';
import { Item, Page, PageHeader, Stagger } from '../ui/Layout';
import { SearchBox } from '../ui/SearchBox';
import { useToast } from '../ui/Toast';
import { useRole } from '../shell/RoleContext';
import { useInvoices } from './shared';
import Link from 'next/link';

export function RetailersPage() {
  const { state, setDraft } = useDemo();
  const role = useRole();
  const router = useRouter();
  const invoices = useInvoices();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = retailersForRole(state, role).filter((r) => `${r.name} ${r.area} ${r.city}`.toLowerCase().includes(q.toLowerCase()));
  const open = state.retailers.find((r) => r.id === openId);
  const orders = ordersForRole(state, role);

  return (
    <Page>
      <PageHeader
        eyebrow={role === 'salesman' ? 'YOUR ROUTE' : 'YOUR CUSTOMERS'}
        title="Retailers"
        detail="Accounts, balances and recent activity. Open an account for the full picture."
        actions={role === 'distributor' ? <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add retailer</Button> : undefined}
      />
      <div className="toolbar plain"><SearchBox value={q} onChange={setQ} label="Search retailers" placeholder="Search by shop, area or city" /></div>
      {list.length === 0 ? (
        <EmptyState
          kind={q ? 'search' : 'retailers'}
          title={q ? 'No retailers found' : 'No retailers yet'}
          detail={q ? 'Try a different shop name or area.' : 'Add your first retailer to start taking orders.'}
          action={q ? <Button variant="secondary" onClick={() => setQ('')}>Clear search</Button> : role === 'distributor' ? <Button variant="primary" onClick={() => setAdding(true)}>Add retailer</Button> : undefined}
        />
      ) : (
        <Stagger className="card-grid" gap={0.05}>
          {list.map((r) => {
            const ledger = retailerLedger(r.id, invoices, state.payments);
            const last = orders.find((o) => o.retailerId === r.id);
            return (
              <Item key={r.id} className="card-item">
                <article className="retailer-card">
                  <div className="retailer-top">
                    <span className="store-avatar"><Store size={19} aria-hidden /></span>
                    {ledger.outstanding > 0 ? <Badge tone="warn">Owes {formatINR(ledger.outstanding)}</Badge> : <Badge tone="good">Settled</Badge>}
                  </div>
                  <h2>{r.name}</h2>
                  <p>{r.area}, {r.city}</p>
                  <dl className="mini-facts">
                    <div><dt>Last order</dt><dd>{last ? formatWhen(last.createdAt, new Date(), false) : '—'}</dd></div>
                    <div><dt>Salesman</dt><dd>{SALESPEOPLE.find((s) => s.id === r.salesmanId)?.name.split(' ')[0]}</dd></div>
                  </dl>
                  <Button variant="secondary" size="sm" onClick={() => setOpenId(r.id)} iconAfter={<ArrowRight size={14} />}>View account</Button>
                </article>
              </Item>
            );
          })}
        </Stagger>
      )}

      <AddRetailer open={adding} onClose={() => setAdding(false)} />

      <Dialog open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.name ?? ''} eyebrow="RETAILER ACCOUNT" variant="drawer">
        {open && (() => {
          const ledger = retailerLedger(open.id, invoices, state.payments);
          const mine = state.orders.filter((o) => o.retailerId === open.id).slice(0, 5);
          const pays = state.payments.filter((p) => p.retailerId === open.id).slice(0, 4);
          return (
            <>
              <p className="muted">{open.area}, {open.city}{open.contact ? ` · ${open.contact}` : ''}</p>
              <dl className="facts">
                <div><dt>Outstanding</dt><dd className="num big">{formatINR(ledger.outstanding)}</dd></div>
                <div><dt>Invoiced</dt><dd className="num">{formatINR(ledger.invoiced)}</dd></div>
                <div><dt>Paid</dt><dd className="num">{formatINR(ledger.paid)}</dd></div>
                {ledger.awaitingVerification > 0 && <div><dt>Awaiting verification</dt><dd className="num">{formatINR(ledger.awaitingVerification)}</dd></div>}
              </dl>
              <h3 className="sub">Recent orders</h3>
              {mine.length === 0 ? <p className="muted">No orders yet.</p> : (
                <ul className="mini-rows">
                  {mine.map((o) => <li key={o.id}><Link href={`/${role}/orders/${o.id}`} className="row-link mono">{o.id}</Link><span>{formatWhen(o.createdAt, new Date(), false)}</span><StatusBadge status={o.status} /></li>)}
                </ul>
              )}
              <h3 className="sub">Recent payments</h3>
              {pays.length === 0 ? <p className="muted">No payments recorded.</p> : (
                <ul className="mini-rows">
                  {pays.map((p) => <li key={p.id}><span className="mono">{p.id}</span><span className="num">{formatINR(p.amount)} · {p.method}</span><Badge tone={p.status === 'verified' ? 'good' : 'warn'}>{p.status === 'verified' ? 'Verified' : 'Awaiting'}</Badge></li>)}
                </ul>
              )}
              <div className="action-row">
                {role === 'salesman' && <Button variant="primary" onClick={() => { setDraft({ cart: [], retailerId: open.id, source: 'voice' }); router.push('/salesman/order-entry'); }}>Book an order</Button>}
                {role === 'distributor' && <Button variant="secondary" href="/distributor/payments">Record a payment</Button>}
              </div>
            </>
          );
        })()}
      </Dialog>
    </Page>
  );
}

function AddRetailer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { run } = useDemo();
  const toast = useToast();
  const [f, setF] = useState({ name: '', area: '', city: 'Jaipur', contact: '', salesmanId: 's1' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateRetailer(f as RetailerInput);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const r = run((s) => addRetailer(s, f));
    if (!r.ok) return toast.error('Could not add retailer', r.error);
    toast.success('Retailer added', f.name);
    setF({ name: '', area: '', city: 'Jaipur', contact: '', salesmanId: 's1' });
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title="Add a retailer" eyebrow="NEW ACCOUNT" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="add-retailer">Add retailer</Button></>}>
      <form id="add-retailer" onSubmit={submit} className="form-grid" noValidate>
        <TextField label="Shop name" value={f.name} onChange={set('name')} error={errors.name} className="span-2" data-autofocus />
        <TextField label="Area" value={f.area} onChange={set('area')} error={errors.area} />
        <TextField label="City" value={f.city} onChange={set('city')} error={errors.city} />
        <TextField label="Mobile number" inputMode="tel" value={f.contact} onChange={set('contact')} error={errors.contact} hint="Optional, 10 digits" />
        <SelectField label="Salesman" value={f.salesmanId} onChange={set('salesmanId')}>
          {SALESPEOPLE.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </SelectField>
      </form>
    </Dialog>
  );
}
