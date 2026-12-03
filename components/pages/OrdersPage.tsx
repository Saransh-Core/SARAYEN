'use client';

import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { distributorMetrics, ordersForRole, retailerById } from '../../lib/domain/selectors';
import { formatINRCompact } from '../../lib/format';
import { useDemo } from '../../lib/store/DemoProvider';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Metric, Page, PageHeader, Panel, Stagger } from '../ui/Layout';
import { SearchBox } from '../ui/SearchBox';
import { Tabs } from '../ui/Tabs';
import { useRole } from '../shell/RoleContext';
import { OrdersTable } from './shared';
import { ClipboardList, PackageCheck, Truck, BadgeIndianRupee } from 'lucide-react';

type Filter = 'all' | 'prepare' | 'delivery' | 'done';

export function OrdersPage() {
  const { state } = useDemo();
  const role = useRole();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const all = useMemo(() => ordersForRole(state, role), [state, role]);

  const buckets: Record<Filter, (s: string) => boolean> = {
    all: () => true,
    prepare: (s) => ['placed', 'confirmed', 'packing', 'ready'].includes(s),
    delivery: (s) => s === 'out_for_delivery',
    done: (s) => s === 'delivered' || s === 'cancelled',
  };
  const rows = all.filter((o) => buckets[filter](o.status)).filter((o) => {
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    return o.id.toLowerCase().includes(needle) || (retailerById(state, o.retailerId)?.name ?? '').toLowerCase().includes(needle);
  });
  const m = distributorMetrics(state);
  const create = role === 'retailer' ? '/retailer/catalog' : role === 'salesman' ? '/salesman/order-entry' : null;

  return (
    <Page>
      <PageHeader
        eyebrow="ORDER BOOK"
        title={role === 'retailer' ? 'Your orders' : 'Orders'}
        detail={role === 'retailer' ? 'Every order for Sharma General Store, from first tap to doorstep.' : role === 'distributor' ? 'Every order, from first call to doorstep.' : 'Orders from the retailers on your route.'}
        actions={create ? <Button variant="primary" icon={<Plus size={16} />} href={create}>{role === 'retailer' ? 'New order' : 'Book an order'}</Button> : role === 'distributor' ? <Button variant="primary" icon={<Plus size={16} />} onClick={() => router.push('/distributor/order-entry')}>Book for a retailer</Button> : undefined}
      />
      {role === 'distributor' && (
        <Stagger className="metric-grid" gap={0.05}>
          <Metric icon={<ClipboardList size={17} />} label="New today" value={m.newOrders} note="Waiting to be confirmed" tone={m.newOrders ? 'warn' : 'default'} />
          <Metric icon={<PackageCheck size={17} />} label="To prepare" value={m.toPrepare} note="Placed, confirmed or packing" />
          <Metric icon={<Truck size={17} />} label="On the road" value={m.onTheRoad} note={`${m.toAssign} awaiting assignment`} />
          <Metric icon={<BadgeIndianRupee size={17} />} label="Order value today" value={m.salesToday} format={formatINRCompact} note="At order-time prices" />
        </Stagger>
      )}
      <Panel flush>
        <div className="toolbar">
          <Tabs
            label="Filter orders"
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: 'all', label: 'All', count: all.length },
              { id: 'prepare', label: 'To prepare', count: all.filter((o) => buckets.prepare(o.status)).length },
              { id: 'delivery', label: 'In delivery', count: all.filter((o) => buckets.delivery(o.status)).length },
              { id: 'done', label: 'Completed', count: all.filter((o) => buckets.done(o.status)).length },
            ]}
          />
          <SearchBox value={q} onChange={setQ} label="Search orders" placeholder="Search order or shop" />
        </div>
        <OrdersTable
          orders={rows}
          showRetailer={role !== 'retailer'}
          empty={
            <EmptyState
              kind={q ? 'search' : 'orders'}
              title={q ? 'No orders match your search' : 'No orders in this view'}
              detail={q ? 'Try an order number or a shop name.' : 'Change the status filter to see other orders.'}
              action={
                q || filter !== 'all' ? (
                  <Button variant="secondary" onClick={() => { setQ(''); setFilter('all'); }}>Show all orders</Button>
                ) : create ? (
                  <Button variant="primary" href={create}>Start an order</Button>
                ) : undefined
              }
            />
          }
        />
      </Panel>
    </Page>
  );
}
