'use client';

import { AlertTriangle, ArrowRight, BadgeIndianRupee, CheckCircle2, Clock3, ClipboardList, Mic, Repeat, ShoppingBag, Store, Truck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isSameDay, formatINR, formatINRCompact, formatLongDate, formatWhen, greetingFor, qtyLabel } from '../../lib/format';
import { distributorMetrics, orderAmount, ordersForRole, retailerById, retailersForRole, retailerOutstanding, STATUS_LABEL } from '../../lib/domain/selectors';
import { retailerLedger } from '../../lib/domain/invoice';
import { isOpenOrder } from '../../lib/domain/actions';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Magnetic } from '../ui/Magnetic';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Item, Metric, Page, PageHeader, Panel, Stagger } from '../ui/Layout';
import { OrderProgress } from '../ui/OrderProgress';
import { useRole } from '../shell/RoleContext';
import { DistributionFlow } from './DistributionFlow';
import { OrdersTable, useInvoices } from './shared';
import { DeliveryRouteTopology } from '../three/DeliveryRouteTopology';
import type { RouteStopNode } from '../three/DeliveryRouteScene';

const TAG = <span className="demo-tag">Fictional demo data</span>;

export function Overview() {
  const role = useRole();
  return role === 'distributor' ? <DistributorOverview /> : role === 'salesman' ? <SalesmanOverview /> : role === 'retailer' ? <RetailerOverview /> : <DeliveryOverview />;
}

function Hello({ role, line }: { role: 'distributor' | 'salesman' | 'retailer' | 'delivery'; line: string }) {
  const first = PERSONAS[role].name.split(' ')[0];
  return (
    <PageHeader
      eyebrow={formatLongDate().toUpperCase()}
      tag={TAG}
      title={
        <>
          Good {greetingFor()}, <em>{first}.</em>
        </>
      }
      detail={line}
    />
  );
}

/* ------------------------------------------------------------- Distributor */

function DistributorOverview() {
  const { state } = useDemo();
  const m = distributorMetrics(state);
  const invoices = useInvoices();
  const queue = [
    ...state.orders.filter((o) => o.status === 'placed').map((o) => ({ id: o.id, tone: 'warn' as const, title: `Confirm ${o.id}`, detail: `${retailerById(state, o.retailerId)?.name} · ${formatINR(orderAmount(state, o).amount)}`, href: `/distributor/orders/${o.id}`, cta: 'Review' })),
    ...state.orders.filter((o) => o.status === 'ready' && !o.assignedToId).map((o) => ({ id: `a-${o.id}`, tone: 'info' as const, title: `Assign delivery for ${o.id}`, detail: `${retailerById(state, o.retailerId)?.name} · packed and ready`, href: `/distributor/orders/${o.id}`, cta: 'Assign' })),
    ...state.orders.filter((o) => o.status === 'ready' && o.assignedToId).map((o) => ({ id: `d-${o.id}`, tone: 'info' as const, title: `Dispatch ${o.id}`, detail: `${retailerById(state, o.retailerId)?.name} · assigned`, href: `/distributor/orders/${o.id}`, cta: 'Dispatch' })),
    ...state.payments.filter((p) => p.status === 'awaiting').map((p) => ({ id: p.id, tone: 'warn' as const, title: `Verify payment ${p.id}`, detail: `${retailerById(state, p.retailerId)?.name} reported ${formatINR(p.amount)} by ${p.method}`, href: '/distributor/payments', cta: 'Verify' })),
  ];
  const low = state.products.filter((p) => p.stock < p.reorderLevel);
  const scheme = state.schemes.find((s) => s.status === 'active');
  const schemeProduct = scheme && state.products.find((p) => p.id === scheme.productId);
  const monthSales = invoices.filter((i) => new Date(i.issuedAt).getMonth() === new Date().getMonth()).reduce((s, i) => s + i.total, 0);

  return (
    <Page>
      <Hello role="distributor" line={`Here is the lay of the land at Rajasthan Wholesale — ${m.newOrders ? `${m.newOrders} new ${m.newOrders === 1 ? 'order is' : 'orders are'} waiting for you.` : 'no new orders are waiting.'}`} />
      <DistributionFlow state={state} />
      <Stagger className="metric-grid" gap={0.06}>
        <Metric icon={<ShoppingBag size={17} />} label="Orders today" value={m.ordersToday} note="Placed since midnight" />
        <Metric icon={<BadgeIndianRupee size={17} />} label="Order value today" value={m.salesToday} format={formatINRCompact} note="At order-time prices" />
        <Metric icon={<Truck size={17} />} label="On the road" value={m.onTheRoad} note={`${m.toAssign} ready to assign`} />
        <Metric icon={<Wallet size={17} />} label="Outstanding" value={m.outstanding} format={formatINR} note={`${formatINRCompact(monthSales)} invoiced this month`} tone={m.outstanding > 0 ? 'warn' : 'default'} />
      </Stagger>

      <div className="grid-2">
        <Panel eyebrow="Your queue" title="Needs your action" action={<Button variant="ghost" size="sm" href="/distributor/orders" iconAfter={<ArrowRight size={14} />}>All orders</Button>}>
          {queue.length === 0 ? (
            <EmptyState kind="orders" title="Everything is moving" detail="No orders, deliveries or payments are waiting on you." />
          ) : (
            <ul className="queue">
              {queue.slice(0, 6).map((q) => (
                <li key={q.id}>
                  <i className={`notice-dot tone-${q.tone}`} aria-hidden />
                  <span>
                    <b>{q.title}</b>
                    <small>{q.detail}</small>
                  </span>
                  <Button size="sm" variant="secondary" href={q.href}>
                    {q.cta}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel eyebrow="A little attention" title="Stock to watch" action={<Button variant="ghost" size="sm" href="/distributor/inventory" iconAfter={<ArrowRight size={14} />}>Inventory</Button>}>
          {low.length === 0 ? (
            <EmptyState kind="inventory" title="Shelves look healthy" detail="No product is below its reorder level." />
          ) : (
            <ul className="stock-list">
              {low.map((p) => (
                <li key={p.id}>
                  <span className="stock-mark"><AlertTriangle size={15} aria-hidden /></span>
                  <span>
                    <b>{p.name}</b>
                    <small>{qtyLabel(p.stock, p.unit)} left · reorder at {p.reorderLevel}</small>
                  </span>
                  <Link href="/distributor/inventory" className="text-link">Adjust</Link>
                </li>
              ))}
            </ul>
          )}
          {scheme && schemeProduct && (
            <Link href="/distributor/schemes" className="scheme-chip">
              <span className="scheme-star" aria-hidden>✳</span>
              <span>
                <b>One active offer</b>
                <small>Buy {scheme.buyQty} {schemeProduct.name}, get {scheme.freeQty} free</small>
              </span>
              <ArrowRight size={14} aria-hidden />
            </Link>
          )}
        </Panel>
      </div>

      <Panel eyebrow="The day, so far" title="Recent orders" flush action={<Button variant="ghost" size="sm" href="/distributor/orders" iconAfter={<ArrowRight size={14} />}>View all</Button>}>
        <OrdersTable orders={state.orders.slice(0, 5)} />
      </Panel>

      <QuickAccess items={[{ href: '/distributor/voice', icon: <Mic size={16} />, label: 'Talk to Sutr' }, { href: '/distributor/schemes', icon: <BadgeIndianRupee size={16} />, label: 'Create an offer' }, { href: '/distributor/retailers', icon: <Store size={16} />, label: 'Retailers' }]} />
    </Page>
  );
}

function QuickAccess({ items }: { items: { href: string; icon: React.ReactNode; label: string }[] }) {
  return (
    <nav className="quick" aria-label="Quick access">
      <span>Quick access</span>
      {items.map((i) => (
        <Link key={i.href} href={i.href}>
          {i.icon}
          {i.label}
          <ArrowRight size={14} aria-hidden />
        </Link>
      ))}
    </nav>
  );
}

/* ---------------------------------------------------------------- Salesman */

function SalesmanOverview() {
  const { state, setDraft } = useDemo();
  const router = useRouter();
  const orders = ordersForRole(state, 'salesman');
  const route = retailersForRole(state, 'salesman');
  const invoices = useInvoices();
  const today = orders.filter((o) => isSameDay(o.createdAt) && o.status !== 'cancelled');
  const owed = route.reduce((s, r) => s + retailerOutstanding(state, r.id), 0);
  const month = orders.filter((o) => new Date(o.createdAt).getMonth() === new Date().getMonth() && o.status !== 'cancelled').reduce((s, o) => s + orderAmount(state, o).amount, 0);
  void invoices;
  return (
    <Page>
      <Hello role="salesman" line="Your route starts with a good conversation. Here is where each shop stands." />
      <Stagger className="metric-grid" gap={0.06}>
        <Metric icon={<ClipboardList size={17} />} label="Orders booked today" value={today.length} note="On your route" />
        <Metric icon={<Store size={17} />} label="Retailers on route" value={route.length} note="Assigned accounts" />
        <Metric icon={<BadgeIndianRupee size={17} />} label="Order value this month" value={month} format={formatINRCompact} note="Non-cancelled orders" />
        <Metric icon={<Wallet size={17} />} label="Outstanding on route" value={owed} format={formatINR} note="Ask for payment on the visit" tone={owed > 0 ? 'warn' : 'default'} />
      </Stagger>

      <VoiceCallout title="Book an order while you visit." detail="Say the shop and the products. Sutr prepares a draft that you review and confirm — nothing is booked by voice alone." cta="Talk to Sutr" href="/salesman/voice" />

      <Panel eyebrow="Your route" title="Retailers to visit">
        <ul className="route-list">
          {route.map((r) => {
            const ledger = retailerLedger(r.id, invoices, state.payments);
            const open = orders.filter((o) => o.retailerId === r.id && isOpenOrder(o)).length;
            return (
              <li key={r.id}>
                <span className="store-avatar"><Store size={18} aria-hidden /></span>
                <span>
                  <b>{r.name}</b>
                  <small>{r.area}, {r.city} · {open} open {open === 1 ? 'order' : 'orders'}</small>
                </span>
                <span className="route-owed">
                  <small>Owes</small>
                  <b className="num">{formatINR(ledger.outstanding)}</b>
                </span>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setDraft({ cart: [], retailerId: r.id, source: 'voice' });
                    router.push('/salesman/order-entry');
                  }}
                >
                  Book order
                </Button>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel eyebrow="Recent activity" title="Orders on your route" flush action={<Button variant="ghost" size="sm" href="/salesman/orders" iconAfter={<ArrowRight size={14} />}>View all</Button>}>
        <OrdersTable orders={orders.slice(0, 4)} />
      </Panel>
    </Page>
  );
}

function VoiceCallout({ title, detail, cta, href }: { title: string; detail: string; cta: string; href: string }) {
  return (
    <section className="callout">
      <span className="callout-icon"><Mic size={22} aria-hidden /></span>
      <div>
        <div className="eyebrow on-dark">Voice first</div>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      <Magnetic>
        <Button variant="gold" size="lg" href={href} iconAfter={<ArrowRight size={16} />}>{cta}</Button>
      </Magnetic>
    </section>
  );
}

/* ---------------------------------------------------------------- Retailer */

function RetailerOverview() {
  const { state, setDraft } = useDemo();
  const router = useRouter();
  const orders = ordersForRole(state, 'retailer');
  const invoices = useInvoices();
  const ledger = retailerLedger(PERSONAS.retailer.scopeId!, invoices, state.payments);
  const open = orders.filter(isOpenOrder);
  const tracking = open[0];
  const lastDelivered = orders.find((o) => o.status === 'delivered');
  const offers = state.schemes.filter((s) => s.status === 'active');
  const next = open.find((o) => o.status === 'out_for_delivery');

  const reorder = () => {
    if (!lastDelivered) return;
    setDraft({ cart: lastDelivered.lines.map((l) => ({ productId: l.productId, qty: l.qty })), retailerId: PERSONAS.retailer.scopeId, source: 'offer' });
    router.push('/retailer/catalog');
  };

  return (
    <Page>
      <Hello role="retailer" line="Everything your store needs, in one place." />
      <Stagger className="metric-grid" gap={0.06}>
        <Metric icon={<ClipboardList size={17} />} label="Open orders" value={open.length} note="Not yet delivered" />
        <Metric icon={<Wallet size={17} />} label="You owe" value={ledger.outstanding} format={formatINR} note={ledger.awaitingVerification ? `${formatINR(ledger.awaitingVerification)} awaiting verification` : 'Invoiced minus payments'} tone={ledger.outstanding > 0 ? 'warn' : 'default'} />
        <Metric icon={<Truck size={17} />} label="Out for delivery" value={next ? 1 : 0} note={next ? `${next.id} arriving today` : 'Nothing on the road'} />
        <Metric icon={<BadgeIndianRupee size={17} />} label="Offers for you" value={offers.length} note="Buy more, get free" />
      </Stagger>

      {tracking && (
        <Panel eyebrow="Tracking" title={`${tracking.id} · ${STATUS_LABEL[tracking.status]}`} action={<Button variant="ghost" size="sm" href={`/retailer/orders/${tracking.id}`} iconAfter={<ArrowRight size={14} />}>Details</Button>}>
          <OrderProgress status={tracking.status} />
        </Panel>
      )}

      <div className="grid-2">
        <section className="callout callout-stack">
          <span className="callout-icon"><Mic size={22} aria-hidden /></span>
          <div>
            <div className="eyebrow on-dark">Voice first</div>
            <h2>Need to restock? Just say it.</h2>
            <p>“10 carton Maggi order karo.” You review the draft before anything is placed.</p>
          </div>
          <Magnetic>
            <Button variant="gold" size="lg" href="/retailer/voice" iconAfter={<ArrowRight size={16} />}>Talk to Sutr</Button>
          </Magnetic>
        </section>
        <Panel eyebrow="One tap" title="Reorder">
          {lastDelivered ? (
            <>
              <p className="muted">Your last delivered order, {lastDelivered.id}, had {lastDelivered.lines.length} products. Review the quantities before you place it again.</p>
              <ul className="mini-lines">
                {lastDelivered.lines.map((l) => (
                  <li key={l.productId}>{qtyLabel(l.qty, state.products.find((p) => p.id === l.productId)?.unit ?? 'unit')} · {state.products.find((p) => p.id === l.productId)?.name}</li>
                ))}
              </ul>
              <Button variant="primary" icon={<Repeat size={16} />} onClick={reorder}>Reorder these items</Button>
            </>
          ) : (
            <EmptyState kind="orders" title="No past orders yet" detail="Once an order is delivered you can reorder it here." action={<Button variant="primary" href="/retailer/catalog">Browse products</Button>} />
          )}
        </Panel>
      </div>

      <Panel eyebrow="Recent" title="Your orders" flush action={<Button variant="ghost" size="sm" href="/retailer/orders" iconAfter={<ArrowRight size={14} />}>View all</Button>}>
        <OrdersTable orders={orders.slice(0, 4)} showRetailer={false} />
      </Panel>
    </Page>
  );
}

/* ---------------------------------------------------------------- Delivery */

function DeliveryOverview() {
  const { state } = useDemo();
  const orders = ordersForRole(state, 'delivery');
  const stops = orders.filter((o) => o.status === 'out_for_delivery');
  const doneToday = orders.filter((o) => o.status === 'delivered' && o.delivery && isSameDay(o.delivery.recordedAt));
  const issues = doneToday.filter((o) => o.delivery!.lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0));
  const nextStop = stops[0];
  const routeNodes: RouteStopNode[] = [...stops, ...doneToday].map((o) => {
    const r = retailerById(state, o.retailerId);
    const short = o.delivery?.lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0);
    return {
      orderId: o.id,
      retailerName: r?.name ?? o.retailerId,
      area: r?.area ?? '',
      city: r?.city ?? '',
      itemsCount: o.lines.length,
      status: o.status === 'out_for_delivery' ? 'out_for_delivery' : short ? 'discrepancy' : 'delivered',
      href: `/delivery/orders/${o.id}`,
    };
  });
  return (
    <Page>
      <Hello role="delivery" line="Your deliveries, clear and on schedule." />
      <Stagger className="metric-grid" gap={0.06}>
        <Metric icon={<Truck size={17} />} label="Stops remaining" value={stops.length} note="Out for delivery" />
        <Metric icon={<CheckCircle2 size={17} />} label="Delivered today" value={doneToday.length} note="Completed and recorded" />
        <Metric icon={<AlertTriangle size={17} />} label="Discrepancies today" value={issues.length} note="Recorded with a reason" tone={issues.length ? 'warn' : 'default'} />
        <Metric icon={<Clock3 size={17} />} label="Next stop" value={nextStop ? 1 : 0} format={(n) => (n ? nextStop?.id ?? '' : '—')} note={nextStop ? retailerById(state, nextStop.retailerId)?.name : 'No stops left'} />
      </Stagger>
      <DeliveryRouteTopology stops={routeNodes} title="Today’s Route Topology" />

      <Panel eyebrow="Up next" title="Today’s stops" action={<Button variant="ghost" size="sm" href="/delivery/deliveries" iconAfter={<ArrowRight size={14} />}>All deliveries</Button>}>
        {stops.length === 0 ? (
          <EmptyState kind="delivery" title="No stops waiting" detail="When the distributor dispatches an order to you, it appears here." />
        ) : (
          <ul className="stop-list">
            {stops.map((o) => {
              const r = retailerById(state, o.retailerId)!;
              return (
                <li key={o.id}>
                  <span className="store-avatar"><Truck size={18} aria-hidden /></span>
                  <span>
                    <b>{r.name}</b>
                    <small>{r.area}, {r.city} · {o.lines.length} products · {formatWhen(o.createdAt)}</small>
                  </span>
                  <Badge tone="info">{o.id}</Badge>
                  <Button variant="primary" size="md" href={`/delivery/orders/${o.id}`} iconAfter={<ArrowRight size={14} />}>Record delivery</Button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <VoiceCallout title="Say what you delivered." detail="Speak the quantities to preview them, then confirm on the delivery screen — your hands stay on the road." cta="Talk to Sutr" href="/delivery/voice" />
    </Page>
  );
}
