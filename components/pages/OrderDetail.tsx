'use client';

import { AlertTriangle, ArrowLeft, Ban, Check, FileText, PackageCheck, Truck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { advanceOrder, assignDelivery, cancelOrder, dispatchOrder, NEXT_STATUS } from '../../lib/domain/actions';
import { retailerLedger } from '../../lib/domain/invoice';
import { orderAmount, productById, retailerById, STATUS_LABEL } from '../../lib/domain/selectors';
import type { Order } from '../../lib/domain/types';
import { formatDate, formatINR, formatWhen, qtyLabel } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Badge, StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField } from '../ui/Field';
import { Page, PageHeader, Panel } from '../ui/Layout';
import { OrderProgress } from '../ui/OrderProgress';
import { useToast } from '../ui/Toast';
import { useRole } from '../shell/RoleContext';
import { DeliveryRecorder } from './DeliveryRecorder';
import { useInvoices } from './shared';

export function OrderDetail({ orderId }: { orderId: string }) {
  const { state, run } = useDemo();
  const role = useRole();
  const toast = useToast();
  const invoices = useInvoices();
  const [personId, setPersonId] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  const order = state.orders.find((o) => o.id === orderId);
  const persona = PERSONAS[role];
  const mine =
    order &&
    (role === 'distributor' ||
      (role === 'retailer' && order.retailerId === persona.scopeId) ||
      (role === 'salesman' && retailerById(state, order.retailerId)?.salesmanId === persona.scopeId) ||
      (role === 'delivery' && order.assignedToId === persona.scopeId));

  if (!order || !mine) {
    return (
      <Page>
        <EmptyState kind="orders" title="Order not found" detail="This order does not exist in this demo session, or it is not part of your account." action={<Button variant="primary" href={`/${role}/orders`}>Back to orders</Button>} />
      </Page>
    );
  }

  const retailer = retailerById(state, order.retailerId)!;
  const assignee = state.deliveryPeople.find((p) => p.id === order.assignedToId);
  const amount = orderAmount(state, order);
  const invoice = invoices.find((i) => i.orderId === order.id);
  const ledger = invoice ? retailerLedger(order.retailerId, invoices, state.payments) : null;
  const invWithBalance = ledger?.invoices.find((i) => i.id === invoice?.id);
  const hideMoney = role === 'delivery';

  const act = (fn: Parameters<typeof run>[0], ok: string, detail?: string) => {
    const r = run(fn);
    if (r.ok) toast.success(ok, detail);
    else toast.error('That did not go through', r.error);
  };

  const needs = order.stockDeducted || order.status === 'delivered' || order.status === 'cancelled' ? [] : order.lines.map((l) => ({ line: l, product: productById(state, l.productId)! })).filter(({ line, product }) => product.stock < line.qty + line.freeQty);
  const canCancel = role === 'distributor' ? ['placed', 'confirmed', 'packing', 'ready'].includes(order.status) : (role === 'retailer' || role === 'salesman') && order.status === 'placed';

  return (
    <Page>
      <Link href={`/${role}/${role === 'delivery' ? 'deliveries' : 'orders'}`} className="back-link"><ArrowLeft size={15} aria-hidden /> {role === 'delivery' ? 'Deliveries' : 'Orders'}</Link>
      <PageHeader
        eyebrow={`ORDER · ${formatWhen(order.createdAt).toUpperCase()}`}
        title={<span className="mono-title">{order.id}</span>}
        detail={<>{retailer.name} · {retailer.area}, {retailer.city}</>}
        actions={<StatusBadge status={order.status} />}
      />

      <Panel eyebrow="Journey" title={STATUS_LABEL[order.status]}>
        <OrderProgress status={order.status} />
        {assignee && order.status !== 'delivered' && order.status !== 'cancelled' && (
          <p className="muted assigned-line"><Truck size={15} aria-hidden /> Assigned to <b>{assignee.name}</b></p>
        )}
      </Panel>

      {/* Role actions */}
      {role === 'distributor' && order.status !== 'delivered' && order.status !== 'cancelled' && (
        <Panel eyebrow="Your next step" title={nextTitle(order)}>
          {needs.length > 0 && (
            <div className="inline-alert warn" role="alert">
              <AlertTriangle size={15} aria-hidden />
              <span>Not enough stock for: {needs.map(({ line, product }) => `${product.name} (${product.stock} on hand, ${line.qty + line.freeQty} needed)`).join('; ')}. Dispatch will be blocked until stock is added in <Link href="/distributor/inventory" className="text-link">Inventory</Link>.</span>
            </div>
          )}
          <div className="action-row">
            {order.status === 'placed' && <Button variant="primary" icon={<Check size={16} />} onClick={() => act((s) => advanceOrder(s, order.id, 'confirmed', persona.name), 'Order confirmed', `${order.id} is confirmed for ${retailer.name}.`)}>Confirm order</Button>}
            {order.status === 'confirmed' && <Button variant="primary" icon={<PackageCheck size={16} />} onClick={() => act((s) => advanceOrder(s, order.id, 'packing', persona.name), 'Packing started')}>Start packing</Button>}
            {order.status === 'packing' && <Button variant="primary" icon={<PackageCheck size={16} />} onClick={() => act((s) => advanceOrder(s, order.id, 'ready', persona.name), 'Marked ready', 'Now choose who will deliver it.')}>Mark packed and ready</Button>}
            {(order.status === 'packing' || order.status === 'ready') && (
              <div className="assign">
                <SelectField label="Delivery person" value={personId || order.assignedToId || ''} onChange={(e) => setPersonId(e.target.value)}>
                  <option value="">Choose…</option>
                  {state.deliveryPeople.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} · {state.orders.filter((o) => o.assignedToId === p.id && o.status === 'out_for_delivery').length} on the road</option>
                  ))}
                </SelectField>
                <Button variant="secondary" disabled={!(personId || order.assignedToId) || (personId || order.assignedToId) === order.assignedToId} onClick={() => act((s) => assignDelivery(s, order.id, personId, persona.name), 'Delivery person assigned', state.deliveryPeople.find((p) => p.id === personId)?.name)}>
                  {order.assignedToId ? 'Reassign' : 'Assign'}
                </Button>
              </div>
            )}
            {order.status === 'ready' && (
              <Button variant="gold" icon={<Truck size={16} />} disabled={!order.assignedToId} onClick={() => act((s) => dispatchOrder(s, order.id, persona.name), 'Dispatched', 'Stock has been deducted and the delivery person has the stop.')}>
                Dispatch to retailer
              </Button>
            )}
            {order.status === 'out_for_delivery' && <p className="muted">Waiting for {assignee?.name ?? 'the delivery person'} to record the delivery. The invoice is created from the quantities they confirm.</p>}
            {canCancel && <Button variant="danger" icon={<Ban size={16} />} onClick={() => setConfirmCancel(true)}>Cancel order</Button>}
          </div>
          {order.status === 'ready' && !order.assignedToId && <p className="muted">Assign a delivery person to enable dispatch.</p>}
        </Panel>
      )}
      {role !== 'distributor' && role !== 'delivery' && canCancel && (
        <div className="action-row"><Button variant="danger" icon={<Ban size={16} />} onClick={() => setConfirmCancel(true)}>Cancel order</Button></div>
      )}
      {role === 'delivery' && order.status === 'out_for_delivery' && order.assignedToId === persona.scopeId && <DeliveryRecorder order={order} />}

      <div className="grid-2 wide-left">
        <Panel eyebrow="What was ordered" title="Items" flush>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num-col">Ordered</th>
                  <th className="num-col">Free</th>
                  {order.delivery && <th className="num-col">Delivered</th>}
                  {!hideMoney && <th className="num-col">Price</th>}
                  {!hideMoney && <th className="num-col">Amount</th>}
                </tr>
              </thead>
              <tbody>
                {order.lines.map((l) => {
                  const p = productById(state, l.productId)!;
                  const d = order.delivery?.lines.find((x) => x.productId === l.productId);
                  const short = d ? d.shortfallQty + d.shortfallFreeQty : 0;
                  return (
                    <tr key={l.productId}>
                      <td><b>{p.name}</b><small>{p.sku}</small></td>
                      <td className="num-col num">{qtyLabel(l.qty, p.unit)}</td>
                      <td className="num-col num">{l.freeQty ? <Badge tone="good" dot={false}>+{l.freeQty} free</Badge> : '—'}</td>
                      {order.delivery && (
                        <td className="num-col num">
                          {d!.deliveredQty + d!.deliveredFreeQty} {short > 0 && <Badge tone="warn" dot={false}>{short} short</Badge>}
                        </td>
                      )}
                      {!hideMoney && <td className="num-col num">{formatINR(l.unitPrice)}</td>}
                      {!hideMoney && <td className="num-col num"><b>{formatINR(l.qty * l.unitPrice)}</b></td>}
                    </tr>
                  );
                })}
              </tbody>
              {!hideMoney && (
                <tfoot>
                  <tr>
                    <td colSpan={order.delivery ? 5 : 4}>{amount.final ? 'Final invoice total' : 'Estimated total (at order-time prices)'}</td>
                    <td className="num-col num"><b>{formatINR(amount.amount)}</b></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Panel>

        <Panel eyebrow="Trail" title="Timeline">
          <ol className="timeline">
            {[...order.events].reverse().map((e, i) => (
              <li key={i}>
                <i aria-hidden />
                <span>
                  <b>{e.status === 'assigned' ? 'Assigned' : STATUS_LABEL[e.status]}</b>
                  <small>{e.note ? `${e.note} · ` : ''}{e.by} · {formatWhen(e.at)}</small>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      {order.delivery && (
        <Panel eyebrow="Delivery record" title={order.delivery.lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0) ? 'Delivered with a discrepancy' : 'Delivered in full'}>
          <p className="muted">Recorded {formatWhen(order.delivery.recordedAt)} by {state.deliveryPeople.find((p) => p.id === order.delivery!.recordedById)?.name ?? 'delivery'}.</p>
          {order.delivery.note && <p>“{order.delivery.note}”</p>}
          {order.delivery.lines.filter((l) => l.shortfallQty + l.shortfallFreeQty > 0).map((l) => (
            <p key={l.productId} className="inline-alert warn"><AlertTriangle size={15} aria-hidden /> {productById(state, l.productId)?.name}: {l.shortfallQty + l.shortfallFreeQty} short ({l.reason}).</p>
          ))}
        </Panel>
      )}

      {invoice && invWithBalance && role !== 'delivery' && (
        <Panel eyebrow="Billing" title={`Invoice ${invoice.id}`} action={<Button variant="secondary" size="sm" icon={<FileText size={15} />} href={`/${role}/invoices/${invoice.id}`}>Open invoice</Button>}>
          <dl className="facts">
            <div><dt>Invoice total</dt><dd className="num">{formatINR(invoice.total)}</dd></div>
            {invoice.adjustment !== 0 && <div><dt>Adjusted for delivery</dt><dd className="num">{invoice.adjustment > 0 ? '−' : '+'}{formatINR(Math.abs(invoice.adjustment))}</dd></div>}
            <div><dt>Paid against it</dt><dd className="num">{formatINR(invWithBalance.paid)}</dd></div>
            <div><dt>Balance</dt><dd className="num"><b>{formatINR(invWithBalance.balance)}</b></dd></div>
          </dl>
          {invWithBalance.balance > 0 && (
            <Button variant="secondary" icon={<Wallet size={15} />} href={`/${role}/payments`}>
              {role === 'retailer' ? 'Report a payment' : role === 'distributor' ? 'Record a payment' : 'View payments'}
            </Button>
          )}
        </Panel>
      )}
      <p className="foot-note">Created {formatDate(order.createdAt)} by {order.placedBy}. Demo session — nothing here is sent to a server.</p>

      <Dialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="Cancel this order?"
        eyebrow="CANCEL ORDER"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmCancel(false)}>Keep order</Button>
            <Button variant="danger" onClick={() => { setConfirmCancel(false); act((s) => cancelOrder(s, order.id, persona.name), 'Order cancelled', order.id); }}>Cancel order</Button>
          </>
        }
      >
        <p>{order.id} for {retailer.name} will be marked cancelled. This demo cannot undo it, except by resetting demo data in Settings.</p>
      </Dialog>
    </Page>
  );
}

function nextTitle(o: Order): string {
  if (NEXT_STATUS[o.status] === undefined) return 'Nothing left to do';
  switch (o.status) {
    case 'placed': return 'Review and confirm';
    case 'confirmed': return 'Prepare the order';
    case 'packing': return 'Finish packing and assign';
    case 'ready': return o.assignedToId ? 'Ready to dispatch' : 'Assign a delivery person';
    case 'out_for_delivery': return 'On the road';
    default: return '';
  }
}
