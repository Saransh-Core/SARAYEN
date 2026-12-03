'use client';

import { ArrowLeft, Clock3, FileText, Plus, Printer, ShieldCheck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { recordPayment, verifyPayment } from '../../lib/domain/actions';
import { allocatePayments, retailerLedger } from '../../lib/domain/invoice';
import { invoicesForRole, paymentsForRole, retailerById, retailersForRole } from '../../lib/domain/selectors';
import type { InvoiceStatus, PaymentMethod } from '../../lib/domain/types';
import { formatDate, formatINR, formatWhen } from '../../lib/format';
import { BUSINESS, PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { useRole } from '../shell/RoleContext';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, TextField } from '../ui/Field';
import { Metric, Page, PageHeader, Panel, Stagger } from '../ui/Layout';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';
import { useInvoices } from './shared';

const INV_TONE: Record<InvoiceStatus, 'good' | 'warn' | 'neutral'> = { paid: 'good', part_paid: 'warn', unpaid: 'neutral' };
const INV_LABEL: Record<InvoiceStatus, string> = { paid: 'Paid', part_paid: 'Part paid', unpaid: 'Unpaid' };

/** Invoices with payments applied, scoped to the viewing role. */
function useScopedInvoices() {
  const { state } = useDemo();
  const role = useRole();
  return useMemo(() => {
    const scoped = invoicesForRole(state, role);
    return allocatePayments(scoped, state.payments);
  }, [state, role]);
}

export function InvoicesPage() {
  const role = useRole();
  const invoices = useScopedInvoices();
  const { state } = useDemo();
  const [tab, setTab] = useState<'all' | 'open' | 'paid'>('all');
  const rows = invoices.filter((i) => (tab === 'all' ? true : tab === 'paid' ? i.status === 'paid' : i.status !== 'paid'));
  const owed = invoices.reduce((s, i) => s + i.balance, 0);
  const total = invoices.reduce((s, i) => s + i.total, 0);
  return (
    <Page>
      <PageHeader
        eyebrow="Billing & records"
        title="Invoices"
        detail="Every bill is created automatically from the quantities actually delivered at the shop — never just what was ordered."
      />
      <Stagger className="metric-grid three" gap={0.05}>
        <Metric icon={<FileText size={17} />} label="Total billed" value={total} format={formatINR} note={`${invoices.length} invoices`} />
        <Metric
          icon={<Wallet size={17} />}
          label={role === 'retailer' ? 'Amount you still owe' : 'Payments customers still owe you'}
          value={owed}
          format={formatINR}
          note="After verified payments"
          tone={owed > 0 ? 'warn' : 'default'}
        />
        <Metric icon={<ShieldCheck size={17} />} label="Fully paid" value={invoices.filter((i) => i.status === 'paid').length} note="Settled invoices" />
      </Stagger>
      <Panel flush>
        <div className="toolbar">
          <Tabs
            label="Invoice status"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'all', label: 'All', count: invoices.length },
              { id: 'open', label: 'Unpaid & partial', count: invoices.filter((i) => i.status !== 'paid').length },
              { id: 'paid', label: 'Paid', count: invoices.filter((i) => i.status === 'paid').length },
            ]}
          />
        </div>
        {rows.length === 0 ? (
          <EmptyState kind="invoices" title="No invoices here" detail="An invoice is generated once a delivery person records a delivery." />
        ) : (
          <div className="table-wrap">
            <table className="table table-cards">
              <thead>
                <tr>
                  <th>Invoice</th>
                  {role !== 'retailer' && <th>Retailer</th>}
                  <th>Issued</th>
                  <th className="num-col">Total</th>
                  <th className="num-col">Paid</th>
                  <th className="num-col">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id}>
                    <td data-label="Invoice">
                      <Link href={`/${role}/invoices/${i.id}`} className="row-link mono">
                        <b>{i.id}</b>
                      </Link>
                      <small>Order {i.orderId}</small>
                    </td>
                    {role !== 'retailer' && <td data-label="Retailer">{retailerById(state, i.retailerId)?.name}</td>}
                    <td data-label="Issued">{formatWhen(i.issuedAt, new Date(), false)}</td>
                    <td data-label="Total" className="num-col num">
                      <b>{formatINR(i.total)}</b>
                      {i.adjustment !== 0 && <small>Adjusted</small>}
                    </td>
                    <td data-label="Paid" className="num-col num">
                      {formatINR(i.paid)}
                    </td>
                    <td data-label="Balance" className="num-col num">
                      <b>{formatINR(i.balance)}</b>
                    </td>
                    <td data-label="Status">
                      <Badge tone={INV_TONE[i.status]}>{INV_LABEL[i.status]}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Page>
  );
}

export function InvoiceDetail({ invoiceId }: { invoiceId: string }) {
  const { state } = useDemo();
  const role = useRole();
  const scoped = useScopedInvoices();
  const inv = scoped.find((i) => i.id === invoiceId);
  if (!inv) {
    return (
      <Page>
        <EmptyState
          kind="invoices"
          title="Invoice not found"
          detail="It does not exist in this session, or it is not part of your account."
          action={
            <Button variant="primary" href={`/${role}/invoices`}>
              Back to invoices
            </Button>
          }
        />
      </Page>
    );
  }
  const r = retailerById(state, inv.retailerId)!;
  const payments = state.payments.filter((p) => p.retailerId === inv.retailerId);
  return (
    <Page>
      <Link href={`/${role}/invoices`} className="back-link">
        <ArrowLeft size={15} aria-hidden /> Invoices
      </Link>
      <PageHeader
        eyebrow="Invoice"
        title={<span className="mono-title">{inv.id}</span>}
        detail={`${r.name} · issued ${formatDate(inv.issuedAt)}`}
        actions={
          <>
            <Badge tone={INV_TONE[inv.status]}>{INV_LABEL[inv.status]}</Badge>
            <Button variant="secondary" icon={<Printer size={15} />} onClick={() => window.print()}>
              Print bill
            </Button>
          </>
        }
      />
      <article className="invoice-doc">
        <header>
          <div>
            <div className="eyebrow">From</div>
            <b>{BUSINESS.legalName}</b>
            <small>{BUSINESS.location} · Demo business</small>
          </div>
          <div>
            <div className="eyebrow">Billed to</div>
            <b>{r.name}</b>
            <small>
              {r.area}, {r.city}
            </small>
          </div>
          <div>
            <div className="eyebrow">Against order</div>
            <Link href={`/${role}/orders/${inv.orderId}`} className="row-link mono">
              <b>{inv.orderId}</b>
            </Link>
            <small>Delivered quantities only</small>
          </div>
        </header>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th className="num-col">Ordered</th>
                <th className="num-col">Billed</th>
                <th className="num-col">Free</th>
                <th className="num-col">Rate</th>
                <th className="num-col">Amount</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.productId}>
                  <td>
                    <b>{l.name}</b>
                    {l.note && <small className="warn-text">{l.note}</small>}
                  </td>
                  <td className="num-col num">
                    {l.orderedQty}
                    {l.orderedFreeQty ? ` +${l.orderedFreeQty}` : ''}
                  </td>
                  <td className="num-col num">
                    <b>{l.billedQty}</b>
                  </td>
                  <td className="num-col num">{l.freeQty || '—'}</td>
                  <td className="num-col num">{formatINR(l.unitPrice)}</td>
                  <td className="num-col num">
                    <b>{formatINR(l.amount)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="invoice-totals">
          <div>
            <dt>Ordered value</dt>
            <dd className="num">{formatINR(inv.orderedTotal)}</dd>
          </div>
          {inv.adjustment !== 0 && (
            <div>
              <dt>Adjustment for delivered quantities</dt>
              <dd className="num">
                {inv.adjustment > 0 ? '−' : '+'}
                {formatINR(Math.abs(inv.adjustment))}
              </dd>
            </div>
          )}
          <div className="grand">
            <dt>Invoice total</dt>
            <dd className="num">{formatINR(inv.total)}</dd>
          </div>
          <div>
            <dt>Paid against this invoice</dt>
            <dd className="num">{formatINR(inv.paid)}</dd>
          </div>
          <div className="grand">
            <dt>Balance due</dt>
            <dd className="num">{formatINR(inv.balance)}</dd>
          </div>
        </dl>
        {inv.notes.length > 0 && (
          <ul className="invoice-notes">
            {inv.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <p className="foot-note">Payments apply to this shop’s oldest open invoices first. Prices are whole rupees; GST is not modelled in this demo.</p>
      </article>
      {role !== 'delivery' && payments.length > 0 && (
        <Panel eyebrow="Payment history" title={`Payments from ${r.name}`}>
          <ul className="mini-rows">
            {payments.map((p) => (
              <li key={p.id}>
                <span className="mono">{p.id}</span>
                <span className="num">
                  {formatINR(p.amount)} · {p.method} · {formatWhen(p.recordedAt, new Date(), false)}
                </span>
                <Badge tone={p.status === 'verified' ? 'good' : 'warn'}>{p.status === 'verified' ? 'Verified' : 'Waiting for check'}</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Page>
  );
}

const METHODS: PaymentMethod[] = ['UPI', 'Cash', 'Cheque', 'Bank transfer'];

export function PaymentsPage() {
  const { state, run } = useDemo();
  const role = useRole();
  const toast = useToast();
  const invoices = useInvoices();
  const payments = paymentsForRole(state, role);
  const retailers = retailersForRole(state, role);
  const [open, setOpen] = useState(false);
  const [retailerId, setRetailerId] = useState(role === 'retailer' ? PERSONAS.retailer.scopeId! : '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');

  const ledgers = retailers.map((r) => retailerLedger(r.id, invoices, state.payments));
  const owed = ledgers.reduce((s, l) => s + l.outstanding, 0);
  const awaiting = payments.filter((p) => p.status === 'awaiting');
  const canRecord = role === 'distributor' || role === 'retailer';
  const selectedLedger = ledgers.find((l) => l.retailerId === retailerId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    const r = run((s) =>
      recordPayment(s, {
        retailerId,
        amount: n,
        method,
        reference,
        recordedBy: PERSONAS[role].name,
        status: role === 'distributor' ? 'verified' : 'awaiting',
      }),
    );
    if (!r.ok) return setError(r.error);
    setError('');
    toast.success(
      role === 'distributor' ? 'Payment recorded' : 'Payment reported',
      role === 'distributor'
        ? `${formatINR(n)} applied to the oldest open invoices.`
        : 'The distributor will confirm it before your balance updates.',
    );
    setOpen(false);
    setAmount('');
    setReference('');
  };
  const verify = (id: string) => {
    const r = run((s) => verifyPayment(s, id));
    if (r.ok) toast.success('Payment verified', 'The shop’s balance has been updated.');
    else toast.error('Could not verify', r.error);
  };

  return (
    <Page>
      <PageHeader
        eyebrow="Khata & collections"
        title="Payments"
        detail={
          role === 'retailer'
            ? 'See what you still owe and report payments you have sent. Your balance updates once the distributor confirms.'
            : 'Track every rupee collected. Payments reduce a customer’s balance once verified.'
        }
        actions={
          canRecord ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setOpen(true)}>
              {role === 'retailer' ? 'Report a payment' : 'Record payment received'}
            </Button>
          ) : undefined
        }
      />
      <Stagger className="metric-grid three" gap={0.05}>
        <Metric
          icon={<Wallet size={17} />}
          label={role === 'retailer' ? 'Payments you still owe' : 'Payments customers still owe you'}
          value={owed}
          format={formatINR}
          note="Bills minus verified payments"
          tone={owed > 0 ? 'warn' : 'default'}
        />
        <Metric
          icon={<Clock3 size={17} />}
          label="Waiting for verification"
          value={awaiting.reduce((s, p) => s + p.amount, 0)}
          format={formatINR}
          note={`${awaiting.length} ${awaiting.length === 1 ? 'payment' : 'payments'} reported`}
        />
        <Metric
          icon={<ShieldCheck size={17} />}
          label="Verified payments"
          value={payments.filter((p) => p.status === 'verified').reduce((s, p) => s + p.amount, 0)}
          format={formatINR}
          note="Settled against invoices"
        />
      </Stagger>

      {role !== 'retailer' && ledgers.length > 0 && (
        <Panel eyebrow="Customer khata" title="Balance by shop">
          <ul className="mini-rows balances">
            {ledgers.map((l) => (
              <li key={l.retailerId}>
                <b>{retailerById(state, l.retailerId)?.name}</b>
                <span className="num">
                  Billed {formatINR(l.invoiced)} · Paid {formatINR(l.paid)}
                </span>
                <b className="num">{formatINR(l.outstanding)}</b>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel flush eyebrow="History" title="Payment records">
        {payments.length === 0 ? (
          <EmptyState kind="payments" title="No payments yet" detail="Recorded and reported payments will appear here." />
        ) : (
          <div className="table-wrap">
            <table className="table table-cards">
              <thead>
                <tr>
                  <th>Reference</th>
                  {role !== 'retailer' && <th>Shop</th>}
                  <th className="num-col">Amount</th>
                  <th>Method</th>
                  <th>Recorded</th>
                  <th>Status</th>
                  {role === 'distributor' && <th className="sr-only">Action</th>}
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td data-label="Reference">
                      <b className="mono">{p.id}</b>
                      {p.reference && <small>{p.reference}</small>}
                    </td>
                    {role !== 'retailer' && <td data-label="Shop">{retailerById(state, p.retailerId)?.name}</td>}
                    <td data-label="Amount" className="num-col num">
                      <b>{formatINR(p.amount)}</b>
                    </td>
                    <td data-label="Method">{p.method}</td>
                    <td data-label="Recorded">
                      {formatWhen(p.recordedAt)}
                      <small>by {p.recordedBy}</small>
                    </td>
                    <td data-label="Status">
                      <Badge tone={p.status === 'verified' ? 'good' : 'warn'}>{p.status === 'verified' ? 'Verified' : 'Waiting for check'}</Badge>
                    </td>
                    {role === 'distributor' && (
                      <td className="go-col">
                        {p.status === 'awaiting' && (
                          <Button size="sm" variant="primary" onClick={() => verify(p.id)}>
                            Verify
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={role === 'retailer' ? 'Report a payment' : 'Record payment received'}
        eyebrow="Payment"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="pay-form">
              {role === 'retailer' ? 'Report payment' : 'Save payment'}
            </Button>
          </>
        }
      >
        <form id="pay-form" onSubmit={submit} className="form-grid" noValidate>
          {role === 'distributor' && (
            <SelectField label="Shop" value={retailerId} onChange={(e) => setRetailerId(e.target.value)} className="span-2" data-autofocus>
              <option value="">Choose a shop…</option>
              {retailers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </SelectField>
          )}
          <TextField
            label="Amount (₹)"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
            hint={selectedLedger ? `Amount currently due: ${formatINR(selectedLedger.outstanding)}` : undefined}
          />
          <SelectField label="Payment mode" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </SelectField>
          <TextField label="Reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} className="span-2" hint="UPI ID, cheque number, or note" />
          {error && (
            <p className="field-error span-2" role="alert">
              {error}
            </p>
          )}
          <p className="muted span-2">
            {role === 'retailer'
              ? 'Reported payments stay “waiting for check” until the distributor confirms them.'
              : 'Payments you record are verified right away and reduce the shop’s oldest unpaid bills.'}{' '}
            Demo session only.
          </p>
        </form>
      </Dialog>
    </Page>
  );
}
