'use client';

import { ArrowRight, Truck, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { assignDelivery, dispatchOrder } from '../../lib/domain/actions';
import { ordersForRole, retailerById } from '../../lib/domain/selectors';
import type { Order } from '../../lib/domain/types';
import { formatINR, formatWhen } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Badge, StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Page, PageHeader, Panel } from '../ui/Layout';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';
import { useRole } from '../shell/RoleContext';
import { DeliveryRouteTopology } from '../three/DeliveryRouteTopology';
import type { RouteStopNode } from '../three/DeliveryRouteScene';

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
    if (r.ok) toast.success('Delivery person assigned', `${o.id} → ${state.deliveryPeople.find((p) => p.id === picks[o.id])?.name}`);
    else toast.error('Could not assign', r.error);
  };
  const dispatch = (o: Order) => {
    const r = run((s) => dispatchOrder(s, o.id, name));
    if (r.ok) toast.success('Dispatched', `${o.id} is on the road. Stock was deducted.`);
    else toast.error('Dispatch blocked', r.error);
  };

  return (
    <Page>
      <PageHeader eyebrow="LAST MILE" title="Deliveries" detail="Assign packed orders, dispatch them, and follow every truck until the shop signs off." />
      <DeliveryRouteTopology stops={routeStops} title="Live Dispatch & Fleet Topology" />
      <Panel eyebrow="Step 1" title="Waiting for a delivery person">
        {unassigned.length === 0 ? (
          <EmptyState kind="delivery" title="Nothing waiting" detail="Orders appear here once packing starts and they have no delivery person." />
        ) : (
          <ul className="queue">
            {unassigned.map((o) => (
              <li key={o.id}>
                <i className={`notice-dot tone-${o.status === 'ready' ? 'info' : 'neutral'}`} aria-hidden />
                <span>
                  <b><Link href={`/distributor/orders/${o.id}`} className="row-link mono">{o.id}</Link> · {retailerById(state, o.retailerId)?.name}</b>
                  <small>{o.lines.length} products · <StatusBadge status={o.status} /></small>
                </span>
                <div className="inline-assign">
                  <select aria-label={`Delivery person for ${o.id}`} value={picks[o.id] ?? ''} onChange={(e) => setPicks({ ...picks, [o.id]: e.target.value })}>
                    <option value="">Choose…</option>
                    {state.deliveryPeople.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <Button size="sm" variant="primary" icon={<UserCheck size={14} />} disabled={!picks[o.id]} onClick={() => assign(o)}>Assign</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel eyebrow="Step 2" title="Assigned — ready to dispatch">
        {assigned.length === 0 ? (
          <EmptyState kind="delivery" title="No assigned orders" detail="Assigned orders wait here until you dispatch them." />
        ) : (
          <ul className="queue">
            {assigned.map((o) => (
              <li key={o.id}>
                <i className="notice-dot tone-info" aria-hidden />
                <span>
                  <b><Link href={`/distributor/orders/${o.id}`} className="row-link mono">{o.id}</Link> · {retailerById(state, o.retailerId)?.name}</b>
                  <small>Assigned to {state.deliveryPeople.find((p) => p.id === o.assignedToId)?.name} · {o.status === 'ready' ? 'packed' : 'still packing'}</small>
                </span>
                <Button size="sm" variant="gold" icon={<Truck size={14} />} disabled={o.status !== 'ready'} onClick={() => dispatch(o)}>{o.status === 'ready' ? 'Dispatch' : 'Finish packing first'}</Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel eyebrow="Step 3" title="On the road">
        {road.length === 0 ? (
          <EmptyState kind="delivery" title="No trucks out" detail="Dispatched orders show here until the delivery person records what was delivered." />
        ) : (
          <ul className="queue">
            {road.map((o) => (
              <li key={o.id}>
                <i className="notice-dot tone-info" aria-hidden />
                <span>
                  <b><Link href={`/distributor/orders/${o.id}`} className="row-link mono">{o.id}</Link> · {retailerById(state, o.retailerId)?.name}</b>
                  <small>With {state.deliveryPeople.find((p) => p.id === o.assignedToId)?.name} · {retailerById(state, o.retailerId)?.area}</small>
                </span>
                <Badge tone="info">Awaiting delivery record</Badge>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="foot-note">Total value on the road: {formatINR(road.reduce((s, o) => s + o.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0), 0))} (estimate).</p>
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
      <PageHeader eyebrow="LAST MILE" title="My deliveries" detail="Open a stop, enter what was actually delivered, and flag anything that went wrong." />
      <DeliveryRouteTopology stops={myStops} title="Assigned Delivery Route" />
      <Tabs label="Delivery status" value={tab} onChange={setTab} tabs={[{ id: 'todo', label: 'To deliver', count: todo.length }, { id: 'done', label: 'Completed', count: done.length }]} />
      {list.length === 0 ? (
        <EmptyState kind="delivery" title={tab === 'todo' ? 'No stops waiting' : 'Nothing completed yet'} detail={tab === 'todo' ? 'When the distributor dispatches an order to you, it will appear here.' : 'Completed deliveries will be listed here.'} />
      ) : (
        <ul className="stop-cards">
          {list.map((o) => {
            const r = retailerById(state, o.retailerId)!;
            const short = o.delivery?.lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0);
            return (
              <li key={o.id} className="stop-card">
                <div className="stop-top">
                  <span className="store-avatar"><Truck size={18} aria-hidden /></span>
                  <div>
                    <b>{r.name}</b>
                    <small>{r.area}, {r.city}</small>
                  </div>
                  <StatusBadge status={o.status} />
                </div>
                <div className="stop-meta">
                  <span className="mono">{o.id}</span>
                  <span>{o.lines.length} products</span>
                  <span>{o.delivery ? formatWhen(o.delivery.recordedAt) : formatWhen(o.createdAt)}</span>
                  {short && <Badge tone="warn">Discrepancy</Badge>}
                </div>
                <Button variant={tab === 'todo' ? 'primary' : 'secondary'} href={`/delivery/orders/${o.id}`} iconAfter={<ArrowRight size={15} />}>{tab === 'todo' ? 'Record delivery' : 'View record'}</Button>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
