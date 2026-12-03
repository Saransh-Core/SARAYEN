'use client';

import { ArrowRight, MapPin, Phone, Truck, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { assignDelivery, dispatchOrder } from '../../lib/domain/actions';
import { orderAmount, ordersForRole, retailerById } from '../../lib/domain/selectors';
import type { Order } from '../../lib/domain/types';
import { formatINR, formatWhen } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { useRole } from '../shell/RoleContext';
import type { RouteStopNode } from '../three/DeliveryRouteScene';
import { DeliveryRouteTopology } from '../three/DeliveryRouteTopology';
import { Badge, StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Page, PageHeader, Panel } from '../ui/Layout';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';

export function DeliveriesPage() {
  return useRole() === 'delivery' ? <MyDeliveries /> : <DispatchBoard />;
}

function DispatchBoard() {
  const { state, run } = useDemo();
  const toast = useToast();
  const [picks, setPicks] = useState<Record<string, string>>({});
  const unassigned = state.orders.filter((o) => (o.status === 'ready' || o.status === 'packing') && !o.assignedToId);
  const assigned = state.orders.filter((o) => (o.status === 'ready' || o.status === 'packing') && o.assignedToId);
  const road = state.orders.filter((o) => o.status === 'out_for_delivery');
  const delivered = state.orders.filter((o) => o.status === 'delivered').slice(0, 3);
  const name = PERSONAS.distributor.name;

  const routeStops: RouteStopNode[] = [
    ...road.map((o) => {
      const r = retailerById(state, o.retailerId);
      return { orderId: o.id, retailerName: r?.name ?? o.retailerId, area: r?.area ?? '', city: r?.city ?? '', itemsCount: o.lines.length, status: 'out_for_delivery' as const, href: `/distributor/orders/${o.id}` };
    }),
    ...assigned.map((o) => {
      const r = retailerById(state, o.retailerId);
      return { orderId: o.id, retailerName: r?.name ?? o.retailerId, area: r?.area ?? '', city: r?.city ?? '', itemsCount: o.lines.length, status: 'ready' as const, href: `/distributor/orders/${o.id}` };
    }),
    ...delivered.map((o) => {
      const r = retailerById(state, o.retailerId);
      const short = o.delivery?.lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0);
      return { orderId: o.id, retailerName: r?.name ?? o.retailerId, area: r?.area ?? '', city: r?.city ?? '', itemsCount: o.lines.length, status: short ? ('discrepancy' as const) : ('delivered' as const), href: `/distributor/orders/${o.id}` };
    }),
  ];

  const assign = (o: Order) => {
    const r = run((s) => assignDelivery(s, o.id, picks[o.id], name));
    if (r.ok) toast.success('Delivery partner assigned', `${o.id} → ${state.deliveryPeople.find((p) => p.id === picks[o.id])?.name}`);
    else toast.error('Could not assign', r.error);
  };
  const dispatch = (o: Order) => {
    const r = run((s) => dispatchOrder(s, o.id, name));
    if (r.ok) toast.success('Order dispatched', `${o.id} is out for delivery. Stock has been deducted.`);
    else toast.error('Dispatch blocked', r.error);
  };

  return (
    <Page>
      <PageHeader
        eyebrow="Dispatch & delivery"
        title="Deliveries"
        detail="Assign packed cartons to delivery partners, send them out, and follow every load until the shop receives it."
      />
      <DeliveryRouteTopology stops={routeStops} title="Active Dispatch & Delivery Stops" />
      <Panel eyebrow="Step 1" title="Waiting for a delivery partner">
        {unassigned.length === 0 ? (
          <EmptyState kind="delivery" title="Nothing waiting" detail="Orders appear here once packing starts and they need a delivery partner." />
        ) : (
          <ul className="queue">
            {unassigned.map((o) => (
              <li key={o.id}>
                <i className={`notice-dot tone-${o.status === 'ready' ? 'info' : 'neutral'}`} aria-hidden />
                <span>
                  <b>
                    <Link href={`/distributor/orders/${o.id}`} className="row-link mono">
                      {o.id}
                    </Link>{' '}
                    · {retailerById(state, o.retailerId)?.name}
                  </b>
                  <small>
                    {o.lines.length} products · <StatusBadge status={o.status} />
                  </small>
                </span>
                <div className="inline-assign">
                  <select aria-label={`Delivery partner for ${o.id}`} value={picks[o.id] ?? ''} onChange={(e) => setPicks({ ...picks, [o.id]: e.target.value })}>
                    <option value="">Choose…</option>
                    {state.deliveryPeople.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="primary" icon={<UserCheck size={14} />} disabled={!picks[o.id]} onClick={() => assign(o)}>
                    Assign
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel eyebrow="Step 2" title="Assigned — ready to send out">
        {assigned.length === 0 ? (
          <EmptyState kind="delivery" title="No assigned orders" detail="Assigned orders wait here until you dispatch them." />
        ) : (
          <ul className="queue">
            {assigned.map((o) => (
              <li key={o.id}>
                <i className="notice-dot tone-info" aria-hidden />
                <span>
                  <b>
                    <Link href={`/distributor/orders/${o.id}`} className="row-link mono">
                      {o.id}
                    </Link>{' '}
                    · {retailerById(state, o.retailerId)?.name}
                  </b>
                  <small>
                    Assigned to {state.deliveryPeople.find((p) => p.id === o.assignedToId)?.name} · {o.status === 'ready' ? 'packed' : 'still packing'}
                  </small>
                </span>
                <Button size="sm" variant="gold" icon={<Truck size={14} />} disabled={o.status !== 'ready'} onClick={() => dispatch(o)}>
                  {o.status === 'ready' ? 'Dispatch now' : 'Finish packing first'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel eyebrow="Step 3" title="Out on the road">
        {road.length === 0 ? (
          <EmptyState kind="delivery" title="No deliveries on the road" detail="Dispatched orders appear here until the delivery partner records handoff." />
        ) : (
          <ul className="queue">
            {road.map((o) => (
              <li key={o.id}>
                <i className="notice-dot tone-info" aria-hidden />
                <span>
                  <b>
                    <Link href={`/distributor/orders/${o.id}`} className="row-link mono">
                      {o.id}
                    </Link>{' '}
                    · {retailerById(state, o.retailerId)?.name}
                  </b>
                  <small>
                    With {state.deliveryPeople.find((p) => p.id === o.assignedToId)?.name} · {retailerById(state, o.retailerId)?.area}
                  </small>
                </span>
                <Badge tone="info">Awaiting delivery record</Badge>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="foot-note">Total stock value currently out for delivery: {formatINR(road.reduce((s, o) => s + o.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0), 0))} (estimate).</p>
    </Page>
  );
}

function MyDeliveries() {
  const { state } = useDemo();
  const orders = ordersForRole(state, 'delivery');
  const [tab, setTab] = useState<'todo' | 'done'>('todo');
  const todo = orders.filter((o) => o.status === 'out_for_delivery');
  const done = orders.filter((o) => o.status === 'delivered');
  const list = tab === 'todo' ? todo : done;

  const myStops: RouteStopNode[] = [...todo, ...done.slice(0, 4)].map((o) => {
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
      <PageHeader
        eyebrow="Field delivery"
        title="My deliveries"
        detail="Check each shop’s address, contact, and cartons. Record actual delivered counts and report any short or damaged packs."
      />
      <DeliveryRouteTopology stops={myStops} title="Assigned Delivery Stops" />
      <Tabs
        label="Delivery status"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'todo', label: 'To deliver', count: todo.length },
          { id: 'done', label: 'Completed', count: done.length },
        ]}
      />
      {list.length === 0 ? (
        <EmptyState
          kind="delivery"
          title={tab === 'todo' ? 'No stops left' : 'Nothing completed yet'}
          detail={tab === 'todo' ? 'When the distributor dispatches an order to you, it will appear here.' : 'Completed deliveries will be listed here.'}
        />
      ) : (
        <ul className="stop-cards">
          {list.map((o) => {
            const r = retailerById(state, o.retailerId)!;
            const short = o.delivery?.lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0);
            const bill = orderAmount(state, o);
            return (
              <li key={o.id} className="stop-card">
                <div className="stop-top">
                  <span className="store-avatar">
                    <Truck size={18} aria-hidden />
                  </span>
                  <div>
                    <b>{r.name}</b>
                    <small>
                      <MapPin size={12} style={{ display: 'inline', verticalAlign: '-1px' }} aria-hidden /> {r.area}, {r.city}
                    </small>
                  </div>
                  <StatusBadge status={o.status} />
                </div>
                <div className="stop-meta">
                  <span className="mono">{o.id}</span>
                  <span>
                    <Phone size={12} style={{ display: 'inline', verticalAlign: '-1px' }} aria-hidden /> {r.contact}
                  </span>
                  <span>{o.lines.length} products</span>
                  <span className="num">
                    {bill.final ? 'Bill' : 'Est.'} {formatINR(bill.amount)}
                  </span>
                  <span>{o.delivery ? formatWhen(o.delivery.recordedAt) : formatWhen(o.createdAt)}</span>
                  {short && <Badge tone="warn">Discrepancy logged</Badge>}
                </div>
                <Button variant={tab === 'todo' ? 'primary' : 'secondary'} href={`/delivery/orders/${o.id}`} iconAfter={<ArrowRight size={15} />}>
                  {tab === 'todo' ? 'Record delivery' : 'View delivery record'}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
