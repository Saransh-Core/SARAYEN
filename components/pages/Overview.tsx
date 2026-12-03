'use client';

import {
  AlertTriangle,
  ArrowRight,
  BadgeIndianRupee,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Clock3,
  MapPin,
  Mic,
  Phone,
  Repeat,
  ShoppingBag,
  Store,
  Truck,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { isOpenOrder } from '../../lib/domain/actions';
import { retailerLedger } from '../../lib/domain/invoice';
import {
  STATUS_LABEL,
  distributorMetrics,
  estimatedOrderTotal,
  orderAmount,
  ordersForRole,
  productById,
  retailerById,
  retailerOutstanding,
  retailersForRole,
} from '../../lib/domain/selectors';
import { formatINR, formatINRCompact, formatLongDate, formatWhen, greetingFor, isSameDay, qtyLabel } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { OnboardingGuide } from '../shell/OnboardingGuide';
import { useRole } from '../shell/RoleContext';
import type { RouteStopNode } from '../three/DeliveryRouteScene';
import { DeliveryRouteTopology } from '../three/DeliveryRouteTopology';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Metric, Page, PageHeader, Panel, Stagger } from '../ui/Layout';
import { Magnetic } from '../ui/Magnetic';
import { OrderProgress } from '../ui/OrderProgress';
import { DistributionFlow } from './DistributionFlow';
import { OrdersTable, useInvoices } from './shared';

const TAG = <span className="demo-tag">Demo business data</span>;

export function Overview() {
  const role = useRole();
  return role === 'distributor' ? (
    <DistributorOverview />
  ) : role === 'salesman' ? (
    <SalesmanOverview />
  ) : role === 'retailer' ? (
    <RetailerOverview />
  ) : (
    <DeliveryOverview />
  );
}

function Hello({ role, line }: { role: 'distributor' | 'salesman' | 'retailer' | 'delivery'; line: string }) {
  const first = PERSONAS[role].name.split(' ')[0];
  return (
    <PageHeader
      eyebrow={formatLongDate()}
      tag={TAG}
      title={
        <>
          Good {greetingFor()}, {first}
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

  const totalStockValue = useMemo(
    () => state.products.reduce((sum, p) => sum + p.stock * p.price, 0),
    [state.products],
  );
  const deliveredTodayCount = useMemo(
    () => state.orders.filter((o) => o.status === 'delivered' && o.delivery && isSameDay(o.delivery.recordedAt)).length,
    [state.orders],
  );

  // Real 7-day sales chart computed strictly from non-cancelled orders
  const last7Days = useMemo(() => {
    const now = new Date();
    const days: { label: string; isToday: boolean; total: number; count: number }[] = [];
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(now);
      d.setDate(now.getDate() - offset);
      const dayOrders = state.orders.filter((o) => o.status !== 'cancelled' && isSameDay(o.createdAt, d));
      const total = dayOrders.reduce((s, o) => s + estimatedOrderTotal(o), 0);
      days.push({
        label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
        isToday: offset === 0,
        total,
        count: dayOrders.length,
      });
    }
    return days;
  }, [state.orders]);
  const maxDaySales = Math.max(...last7Days.map((d) => d.total), 1);
  const weekSalesTotal = last7Days.reduce((s, d) => s + d.total, 0);

  // Best-selling products computed from real non-cancelled order lines
  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; unit: string; qty: number; revenue: number }>();
    for (const o of state.orders) {
      if (o.status === 'cancelled') continue;
      for (const l of o.lines) {
        const prod = productById(state, l.productId);
        const prev = map.get(l.productId);
        const rev = l.qty * l.unitPrice;
        if (prev) {
          prev.qty += l.qty;
          prev.revenue += rev;
        } else {
          map.set(l.productId, { name: prod?.name ?? l.productId, unit: prod?.unit ?? 'unit', qty: l.qty, revenue: rev });
        }
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [state]);
  const maxProductRev = Math.max(...topProducts.map((p) => p.revenue), 1);

  // Sales by retailer computed from real non-cancelled orders
  const topRetailers = useMemo(() => {
    const map = new Map<string, { name: string; area: string; orders: number; revenue: number }>();
    for (const o of state.orders) {
      if (o.status === 'cancelled') continue;
      const r = retailerById(state, o.retailerId);
      const rev = orderAmount(state, o).amount;
      const prev = map.get(o.retailerId);
      if (prev) {
        prev.orders += 1;
        prev.revenue += rev;
      } else {
        map.set(o.retailerId, { name: r?.name ?? o.retailerId, area: r?.area ?? '', orders: 1, revenue: rev });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [state]);
  const maxRetailerRev = Math.max(...topRetailers.map((r) => r.revenue), 1);

  // Recent business activity merged from real events, stock movements, and payments
  const activity = useMemo(() => {
    const items: { id: string; at: string; title: string; detail: string; tone: 'good' | 'warn' | 'info' | 'neutral' }[] = [];
    for (const o of state.orders) {
      const shop = retailerById(state, o.retailerId)?.name ?? 'Shop';
      for (const ev of o.events.slice(0, 2)) {
        const evTitle = ev.status === 'assigned' ? 'Delivery assigned' : STATUS_LABEL[ev.status];
        items.push({
          id: `ev-${o.id}-${ev.at}-${ev.status}`,
          at: ev.at,
          title: `${o.id} · ${evTitle}`,
          detail: `${shop} · by ${ev.by}`,
          tone: o.status === 'delivered' ? 'good' : o.status === 'placed' ? 'warn' : 'info',
        });
      }
    }
    for (const mv of state.movements.slice(0, 4)) {
      const prod = state.products.find((p) => p.id === mv.productId)?.name ?? 'Product';
      items.push({
        id: `mv-${mv.id}`,
        at: mv.at,
        title: `Stock ${mv.delta > 0 ? `+${mv.delta}` : mv.delta} · ${prod}`,
        detail: `${mv.reason} · by ${mv.by}`,
        tone: mv.delta > 0 ? 'good' : 'neutral',
      });
    }
    for (const pay of state.payments.slice(0, 4)) {
      const shop = retailerById(state, pay.retailerId)?.name ?? 'Shop';
      items.push({
        id: `pay-${pay.id}`,
        at: pay.recordedAt,
        title: `Payment ${formatINR(pay.amount)} (${pay.method})`,
        detail: `${shop} · ${pay.status === 'verified' ? 'Verified' : 'Waiting for check'}`,
        tone: pay.status === 'verified' ? 'good' : 'warn',
      });
    }
    return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 6);
  }, [state]);

  const queue = [
    ...state.orders
      .filter((o) => o.status === 'placed')
      .map((o) => ({
        id: o.id,
        tone: 'warn' as const,
        title: `Approve new order ${o.id}`,
        detail: `${retailerById(state, o.retailerId)?.name} · ${formatINR(orderAmount(state, o).amount)}`,
        href: `/distributor/orders/${o.id}`,
        cta: 'Review',
      })),
    ...state.orders
      .filter((o) => o.status === 'ready' && !o.assignedToId)
      .map((o) => ({
        id: `a-${o.id}`,
        tone: 'info' as const,
        title: `Assign delivery person for ${o.id}`,
        detail: `${retailerById(state, o.retailerId)?.name} · packed and waiting`,
        href: `/distributor/orders/${o.id}`,
        cta: 'Assign',
      })),
    ...state.orders
      .filter((o) => o.status === 'ready' && o.assignedToId)
      .map((o) => ({
        id: `d-${o.id}`,
        tone: 'info' as const,
        title: `Send out ${o.id} for delivery`,
        detail: `${retailerById(state, o.retailerId)?.name} · driver assigned`,
        href: `/distributor/orders/${o.id}`,
        cta: 'Dispatch',
      })),
    ...state.payments
      .filter((p) => p.status === 'awaiting')
      .map((p) => ({
        id: p.id,
        tone: 'warn' as const,
        title: `Check payment ${p.id}`,
        detail: `${retailerById(state, p.retailerId)?.name} sent ${formatINR(p.amount)} via ${p.method}`,
        href: '/distributor/payments',
        cta: 'Verify',
      })),
  ];

  const low = state.products.filter((p) => p.stock < p.reorderLevel);
  const scheme = state.schemes.find((s) => s.status === 'active');
  const schemeProduct = scheme && state.products.find((p) => p.id === scheme.productId);
  const monthSales = invoices
    .filter((i) => new Date(i.issuedAt).getMonth() === new Date().getMonth())
    .reduce((s, i) => s + i.total, 0);

  return (
    <Page>
      <Hello
        role="distributor"
        line="Your daily business view at Rajasthan Wholesale — orders, godown stock, deliveries, and customer payments."
      />

      <OnboardingGuide role="distributor" />

      {/* Plain-language Daily Business Summary calculated strictly from real state */}
      <section className="daily-brief" aria-label="Daily business summary">
        <div className="daily-brief-copy">
          <span className="eyebrow">Today’s summary</span>
          <p>
            Today you have <strong>{m.ordersToday} {m.ordersToday === 1 ? 'order' : 'orders'}</strong> worth{' '}
            <strong>{formatINR(m.salesToday)}</strong>, <strong>{deliveredTodayCount} delivered</strong>,{' '}
            <strong>{m.newOrders} waiting for approval</strong>, and{' '}
            <strong>{m.lowStock} {m.lowStock === 1 ? 'item' : 'items'} low on stock</strong>.
          </p>
        </div>
        <div className="daily-brief-actions">
          <Button size="sm" variant="primary" href="/distributor/orders">
            Review orders
          </Button>
          <Button size="sm" variant="secondary" href="/distributor/inventory">
            Check and correct stock
          </Button>
        </div>
      </section>

      <Stagger className="metric-grid" gap={0.05}>
        <Metric
          icon={<BadgeIndianRupee size={17} />}
          label="Today’s sales"
          value={m.salesToday}
          format={formatINRCompact}
          note={`${m.ordersToday} ${m.ordersToday === 1 ? 'order' : 'orders'} placed since midnight`}
        />
        <Metric
          icon={<ShoppingBag size={17} />}
          label="Pending orders"
          value={m.toPrepare + m.toAssign}
          note={`${m.newOrders} new · ${m.onTheRoad} out on delivery`}
        />
        <Metric
          icon={<Boxes size={17} />}
          label="Total stock value"
          value={totalStockValue}
          format={formatINRCompact}
          note={m.lowStock ? `${m.lowStock} products below reorder level` : 'All products above reorder level'}
          tone={m.lowStock > 0 ? 'warn' : 'default'}
        />
        <Metric
          icon={<Wallet size={17} />}
          label="Payments customers owe you"
          value={m.outstanding}
          format={formatINR}
          note={`${formatINRCompact(monthSales)} billed this month`}
          tone={m.outstanding > 0 ? 'warn' : 'default'}
        />
      </Stagger>

      <DistributionFlow state={state} />

      <div className="grid-2">
        <Panel
          eyebrow="Action list"
          title="Needs your attention now"
          action={
            <Button variant="ghost" size="sm" href="/distributor/orders" iconAfter={<ArrowRight size={14} />}>
              All orders
            </Button>
          }
        >
          {queue.length === 0 ? (
            <EmptyState kind="orders" title="Everything is caught up" detail="No pending orders, unassigned deliveries, or unverified payments." />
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

        <Panel
          eyebrow="Godown alerts"
          title="Stock running low"
          action={
            <Button variant="ghost" size="sm" href="/distributor/inventory" iconAfter={<ArrowRight size={14} />}>
              Manage stock
            </Button>
          }
        >
          {low.length === 0 ? (
            <EmptyState kind="inventory" title="Stock levels look healthy" detail="No product is below its reorder threshold right now." />
          ) : (
            <ul className="stock-list">
              {low.map((p) => (
                <li key={p.id}>
                  <span className="stock-mark">
                    <AlertTriangle size={15} aria-hidden />
                  </span>
                  <span>
                    <b>{p.name}</b>
                    <small>
                      {qtyLabel(p.stock, p.unit)} left · reorder at {p.reorderLevel}
                    </small>
                  </span>
                  <Link href="/distributor/inventory" className="text-link">
                    Update stock
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {scheme && schemeProduct && (
            <Link href="/distributor/schemes" className="scheme-chip">
              <span className="scheme-star" aria-hidden>
                ✳
              </span>
              <span>
                <b>Active trade offer</b>
                <small>
                  Buy {scheme.buyQty} {schemeProduct.name}, get {scheme.freeQty} free
                </small>
              </span>
              <ArrowRight size={14} aria-hidden />
            </Link>
          )}
        </Panel>
      </div>

      {/* Business Analytics — Computed strictly from real orders, products, and retailers */}
      <div className="analytics-grid">
        <Panel
          eyebrow="Business analytics"
          title="Sales over the last 7 days"
          action={<span className="mono muted">{formatINR(weekSalesTotal)} total</span>}
        >
          <div className="sales-period-bars" role="img" aria-label="7-day sales volume bar chart">
            {last7Days.map((day) => {
              const pct = Math.max(4, Math.round((day.total / maxDaySales) * 100));
              return (
                <div key={day.label} className="period-col" title={`${day.label}: ${formatINR(day.total)} (${day.count} orders)`}>
                  <div className="period-bar-wrap">
                    <div className={`period-bar ${day.isToday ? 'is-today' : ''}`} style={{ height: `${day.total > 0 ? pct : 3}%` }} />
                  </div>
                  <small>{day.isToday ? 'Today' : day.label}</small>
                </div>
              );
            })}
          </div>
          <p className="foot-note">Orange bar marks today’s orders. Hover any day to see exact value.</p>
        </Panel>

        <Panel eyebrow="Business analytics" title="Best-selling products">
          {topProducts.length === 0 ? (
            <p className="muted">No product sales recorded yet.</p>
          ) : (
            <div className="chart-bars">
              {topProducts.map((p) => (
                <div key={p.name} className="chart-row">
                  <div className="chart-row-head">
                    <b>{p.name}</b>
                    <span>
                      {qtyLabel(p.qty, p.unit)} · {formatINRCompact(p.revenue)}
                    </span>
                  </div>
                  <div className="chart-track">
                    <div className="chart-fill" style={{ width: `${Math.max(8, Math.round((p.revenue / maxProductRev) * 100))}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel eyebrow="Business analytics" title="Top buying shops">
          {topRetailers.length === 0 ? (
            <p className="muted">No retailer orders recorded yet.</p>
          ) : (
            <div className="chart-bars">
              {topRetailers.map((r) => (
                <div key={r.name} className="chart-row">
                  <div className="chart-row-head">
                    <b>{r.name}</b>
                    <span>
                      {r.orders} {r.orders === 1 ? 'order' : 'orders'} · {formatINRCompact(r.revenue)}
                    </span>
                  </div>
                  <div className="chart-track">
                    <div className="chart-fill accent" style={{ width: `${Math.max(8, Math.round((r.revenue / maxRetailerRev) * 100))}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel eyebrow="Activity history" title="Recent business activity">
          {activity.length === 0 ? (
            <p className="muted">Activity updates will appear here as orders, stock, and payments change.</p>
          ) : (
            <ul className="activity-list">
              {activity.map((ev) => (
                <li key={ev.id}>
                  <i className={`notice-dot tone-${ev.tone}`} aria-hidden />
                  <span>
                    <b>{ev.title}</b>
                    <small>{ev.detail}</small>
                  </span>
                  <small className="mono">{formatWhen(ev.at)}</small>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel
        eyebrow="Order book"
        title="Recent orders"
        flush
        action={
          <Button variant="ghost" size="sm" href="/distributor/orders" iconAfter={<ArrowRight size={14} />}>
            View all
          </Button>
        }
      >
        <OrdersTable orders={state.orders.slice(0, 5)} />
      </Panel>

      <QuickAccess
        items={[
          { href: '/distributor/voice', icon: <Mic size={16} />, label: 'Voice assistant' },
          { href: '/distributor/schemes', icon: <BadgeIndianRupee size={16} />, label: 'Manage offers' },
          { href: '/distributor/retailers', icon: <Store size={16} />, label: 'Customer directory' },
        ]}
      />
    </Page>
  );
}

function QuickAccess({ items }: { items: { href: string; icon: React.ReactNode; label: string }[] }) {
  return (
    <nav className="quick" aria-label="Quick access">
      <span>Quick links</span>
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

type VisitStatus = 'pending' | 'in_progress' | 'visited';
interface VisitRecord {
  status: VisitStatus;
  note: string;
}

const VISITS_KEY = 'sutr.salesman.visits.v1';
const DAILY_TARGET_INR = 25000;

function SalesmanOverview() {
  const { state, setDraft } = useDemo();
  const router = useRouter();
  const orders = ordersForRole(state, 'salesman');
  const route = retailersForRole(state, 'salesman');
  const invoices = useInvoices();
  const [visits, setVisits] = useState<Record<string, VisitRecord>>({});

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(VISITS_KEY);
      if (saved) setVisits(JSON.parse(saved));
    } catch {}
  }, []);

  const updateVisit = (retailerId: string, next: VisitRecord) => {
    setVisits((prev) => {
      const updated = { ...prev, [retailerId]: next };
      try {
        window.sessionStorage.setItem(VISITS_KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const cycleVisit = (retailerId: string) => {
    const cur = visits[retailerId]?.status ?? 'pending';
    const nextStatus: VisitStatus = cur === 'pending' ? 'in_progress' : cur === 'in_progress' ? 'visited' : 'pending';
    updateVisit(retailerId, { status: nextStatus, note: visits[retailerId]?.note ?? '' });
  };

  const todayOrders = orders.filter((o) => isSameDay(o.createdAt) && o.status !== 'cancelled');
  const todaySales = todayOrders.reduce((s, o) => s + orderAmount(state, o).amount, 0);
  const targetPct = Math.min(100, Math.round((todaySales / DAILY_TARGET_INR) * 100));
  const visitedCount = route.filter((r) => visits[r.id]?.status === 'visited').length;
  const owed = route.reduce((s, r) => s + retailerOutstanding(state, r.id), 0);
  const month = orders
    .filter((o) => new Date(o.createdAt).getMonth() === new Date().getMonth() && o.status !== 'cancelled')
    .reduce((s, o) => s + orderAmount(state, o).amount, 0);

  return (
    <Page>
      <Hello role="salesman" line="Track your daily sales target, log shop visits, and book orders quickly on your route." />
      <OnboardingGuide role="salesman" />

      <Stagger className="metric-grid" gap={0.05}>
        <Metric icon={<ClipboardList size={17} />} label="Orders booked today" value={todayOrders.length} note={`${formatINR(todaySales)} booked today`} />
        <Metric icon={<Store size={17} />} label="Shops visited today" value={visitedCount} note={`of ${route.length} shops on your route`} />
        <Metric icon={<BadgeIndianRupee size={17} />} label="Sales this month" value={month} format={formatINRCompact} note="Confirmed & delivered orders" />
        <Metric
          icon={<Wallet size={17} />}
          label="Payments due on route"
          value={owed}
          format={formatINR}
          note="Remind shops during your visit"
          tone={owed > 0 ? 'warn' : 'default'}
        />
      </Stagger>

      <Panel
        eyebrow="Daily goal"
        title="Sales target progress"
        action={<span className="mono">{targetPct}% achieved</span>}
      >
        <div className="target-bar-wrap">
          <div className="target-bar-meta">
            <span>
              Booked today: <b>{formatINR(todaySales)}</b>
            </span>
            <span>
              Daily target: <b>{formatINR(DAILY_TARGET_INR)}</b>
            </span>
          </div>
          <div className="chart-track" style={{ height: 12 }}>
            <div className={`chart-fill ${targetPct >= 100 ? '' : 'warn'}`} style={{ width: `${Math.max(4, targetPct)}%` }} />
          </div>
          <small className="muted">
            {todaySales >= DAILY_TARGET_INR
              ? 'Great work — you have met your daily booking target.'
              : `${formatINR(DAILY_TARGET_INR - todaySales)} remaining to reach today’s target.`}
          </small>
        </div>
      </Panel>

      <VoiceCallout
        title="Book an order while speaking with the shopkeeper."
        detail="Say the shop name and carton quantities in Hindi, Hinglish, or English. SUTR prepares a draft for you to check before placing."
        cta="Open Voice Assistant"
        href="/salesman/voice"
      />

      <Panel eyebrow="Today’s beat" title="Retailers on your route">
        <ul className="route-list">
          {route.map((r) => {
            const ledger = retailerLedger(r.id, invoices, state.payments);
            const open = orders.filter((o) => o.retailerId === r.id && isOpenOrder(o)).length;
            const visit = visits[r.id]?.status ?? 'pending';
            return (
              <li key={r.id}>
                <span className="store-avatar">
                  <Store size={18} aria-hidden />
                </span>
                <span>
                  <b>{r.name}</b>
                  <small>
                    {r.area}, {r.city} · {r.contact} · {open} open {open === 1 ? 'order' : 'orders'}
                  </small>
                </span>
                <span className="route-owed">
                  <small>Owes</small>
                  <b className="num">{formatINR(ledger.outstanding)}</b>
                </span>
                <div className="visit-actions">
                  <Button
                    size="sm"
                    variant={visit === 'visited' ? 'secondary' : visit === 'in_progress' ? 'gold' : 'ghost'}
                    onClick={() => cycleVisit(r.id)}
                  >
                    {visit === 'visited' ? 'Visited ✓' : visit === 'in_progress' ? 'Finish visit' : 'Start visit'}
                  </Button>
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
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel
        eyebrow="Recent orders"
        title="Orders on your route"
        flush
        action={
          <Button variant="ghost" size="sm" href="/salesman/orders" iconAfter={<ArrowRight size={14} />}>
            View all
          </Button>
        }
      >
        <OrdersTable orders={orders.slice(0, 4)} />
      </Panel>
    </Page>
  );
}

function VoiceCallout({ title, detail, cta, href }: { title: string; detail: string; cta: string; href: string }) {
  return (
    <section className="callout">
      <span className="callout-icon">
        <Mic size={22} aria-hidden />
      </span>
      <div>
        <div className="eyebrow on-dark">Voice assistant</div>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      <Magnetic>
        <Button variant="gold" size="lg" href={href} iconAfter={<ArrowRight size={16} />}>
          {cta}
        </Button>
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
    setDraft({
      cart: lastDelivered.lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      retailerId: PERSONAS.retailer.scopeId,
      source: 'offer',
    });
    router.push('/retailer/catalog');
  };

  return (
    <Page>
      <Hello role="retailer" line="Order wholesale stock, track your delivery, and check your bills in one clear place." />
      <OnboardingGuide role="retailer" />

      <Stagger className="metric-grid" gap={0.05}>
        <Metric icon={<ClipboardList size={17} />} label="Open orders" value={open.length} note="Being packed or on the road" />
        <Metric
          icon={<Wallet size={17} />}
          label="Payments you still owe"
          value={ledger.outstanding}
          format={formatINR}
          note={ledger.awaitingVerification ? `${formatINR(ledger.awaitingVerification)} waiting for check` : 'Bills minus verified payments'}
          tone={ledger.outstanding > 0 ? 'warn' : 'default'}
        />
        <Metric icon={<Truck size={17} />} label="Out for delivery" value={next ? 1 : 0} note={next ? `${next.id} arriving today` : 'No truck en route'} />
        <Metric icon={<BadgeIndianRupee size={17} />} label="Active offers" value={offers.length} note="Free units applied automatically" />
      </Stagger>

      {tracking && (
        <Panel
          eyebrow="Order tracking"
          title={`${tracking.id} · ${STATUS_LABEL[tracking.status]}`}
          action={
            <Button variant="ghost" size="sm" href={`/retailer/orders/${tracking.id}`} iconAfter={<ArrowRight size={14} />}>
              View details
            </Button>
          }
        >
          <OrderProgress status={tracking.status} />
        </Panel>
      )}

      <div className="grid-2">
        <section className="callout callout-stack">
          <span className="callout-icon">
            <Mic size={22} aria-hidden />
          </span>
          <div>
            <div className="eyebrow on-dark">Voice ordering</div>
            <h2>Restock your shop just by speaking.</h2>
            <p>Say “10 carton Maggi aur 5 Fortune oil order karo.” You always check the draft before placing.</p>
          </div>
          <Magnetic>
            <Button variant="gold" size="lg" href="/retailer/voice" iconAfter={<ArrowRight size={16} />}>
              Order by voice
            </Button>
          </Magnetic>
        </section>

        <Panel eyebrow="Quick repeat" title="Reorder your usual items">
          {lastDelivered ? (
            <>
              <p className="muted">
                Your last delivered order ({lastDelivered.id}) had {lastDelivered.lines.length} products. Review and adjust quantities anytime.
              </p>
              <ul className="mini-lines">
                {lastDelivered.lines.map((l) => (
                  <li key={l.productId}>
                    {qtyLabel(l.qty, state.products.find((p) => p.id === l.productId)?.unit ?? 'unit')} ·{' '}
                    {state.products.find((p) => p.id === l.productId)?.name}
                  </li>
                ))}
              </ul>
              <Button variant="primary" icon={<Repeat size={16} />} onClick={reorder}>
                Load into cart
              </Button>
            </>
          ) : (
            <EmptyState
              kind="orders"
              title="No past orders yet"
              detail="Once an order is delivered you can repeat it in one tap."
              action={
                <Button variant="primary" href="/retailer/catalog">
                  Browse catalogue
                </Button>
              }
            />
          )}
        </Panel>
      </div>

      <Panel
        eyebrow="Order history"
        title="Your orders"
        flush
        action={
          <Button variant="ghost" size="sm" href="/retailer/orders" iconAfter={<ArrowRight size={14} />}>
            View all
          </Button>
        }
      >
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
      <Hello role="delivery" line="Your assigned stops for today — clear shop addresses, contacts, and simple delivery recording." />
      <OnboardingGuide role="delivery" />

      <Stagger className="metric-grid" gap={0.05}>
        <Metric icon={<Truck size={17} />} label="Stops left today" value={stops.length} note="Waiting for shop handoff" />
        <Metric icon={<CheckCircle2 size={17} />} label="Delivered today" value={doneToday.length} note="Completed and recorded" />
        <Metric
          icon={<AlertTriangle size={17} />}
          label="Short or damaged"
          value={issues.length}
          note="Logged with a reason"
          tone={issues.length ? 'warn' : 'default'}
        />
        <Metric
          icon={<Clock3 size={17} />}
          label="Next stop"
          value={nextStop ? 1 : 0}
          format={(n) => (n ? nextStop?.id ?? '' : 'Done')}
          note={nextStop ? retailerById(state, nextStop.retailerId)?.name : 'All stops completed'}
        />
      </Stagger>

      <DeliveryRouteTopology stops={routeNodes} title="Today’s Delivery Route" />

      <Panel
        eyebrow="Delivery checklist"
        title="Stops to deliver"
        action={
          <Button variant="ghost" size="sm" href="/delivery/deliveries" iconAfter={<ArrowRight size={14} />}>
            All deliveries
          </Button>
        }
      >
        {stops.length === 0 ? (
          <EmptyState kind="delivery" title="No stops left" detail="When the distributor sends out an order assigned to you, it appears here." />
        ) : (
          <ul className="stop-list">
            {stops.map((o) => {
              const r = retailerById(state, o.retailerId)!;
              const est = orderAmount(state, o).amount;
              return (
                <li key={o.id}>
                  <span className="store-avatar">
                    <Truck size={18} aria-hidden />
                  </span>
                  <span>
                    <b>
                      {r.name} · <span className="mono">{o.id}</span>
                    </b>
                    <small>
                      <MapPin size={12} style={{ display: 'inline', verticalAlign: '-1px' }} aria-hidden /> {r.area}, {r.city} ·{' '}
                      <Phone size={12} style={{ display: 'inline', verticalAlign: '-1px' }} aria-hidden /> {r.contact}
                    </small>
                    <small>
                      {o.lines.length} products · Est. bill {formatINR(est)} · {formatWhen(o.createdAt)}
                    </small>
                  </span>
                  <Badge tone="info">Pending handoff</Badge>
                  <Button variant="primary" size="md" href={`/delivery/orders/${o.id}`} iconAfter={<ArrowRight size={14} />}>
                    Record delivery
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <VoiceCallout
        title="Speak what was delivered at the shop."
        detail="Say the order and delivered quantities to preview them, then confirm on screen — fast even when your hands are full."
        cta="Open Voice Assistant"
        href="/delivery/voice"
      />
    </Page>
  );
}
