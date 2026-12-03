'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isSameDay } from '../../lib/format';
import type { DemoState } from '../../lib/domain/types';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { WarehouseDigitalTwin } from '../three/WarehouseDigitalTwin';

interface Stage {
  key: string;
  label: string;
  count: number;
  href: string;
}

/**
 * Interactive 3D godown view paired with the 5-stage order progress bar.
 * Displays live stock health, packing activity, and clickable order queues.
 */
export function DistributionFlow({ state }: { state: DemoState }) {
  const router = useRouter();
  const count = (pred: (o: DemoState['orders'][number]) => boolean) => state.orders.filter(pred).length;
  const stages: Stage[] = [
    { key: 'placed', label: 'New orders', count: count((o) => o.status === 'placed'), href: '/distributor/orders' },
    { key: 'prep', label: 'Packing in godown', count: count((o) => o.status === 'confirmed' || o.status === 'packing'), href: '/distributor/orders' },
    { key: 'ready', label: 'Ready to load', count: count((o) => o.status === 'ready'), href: '/distributor/deliveries' },
    { key: 'road', label: 'Out for delivery', count: count((o) => o.status === 'out_for_delivery'), href: '/distributor/deliveries' },
    { key: 'done', label: 'Delivered today', count: count((o) => o.status === 'delivered' && Boolean(o.delivery) && isSameDay(o.delivery!.recordedAt)), href: '/distributor/invoices' },
  ];
  const activeOrders = stages.slice(0, 4).reduce((sum, s) => sum + s.count, 0);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <WarehouseDigitalTwin
        products={state.products}
        activeOrdersCount={activeOrders}
        eyebrow="3D Godown View"
        title="Live Warehouse Racks & Dispatch Floor"
        onSelectProduct={() => router.push('/distributor/inventory')}
      />

      <section className="flow" aria-label="Order progress pipeline">
        <div className="flow-head">
          <div>
            <div className="eyebrow on-dark">Order progress</div>
            <h2 className="flow-title">From order to shop doorstep</h2>
          </div>
          <span className="flow-legend">
            <i aria-hidden /> Stages with active orders right now
          </span>
        </div>
        <ol className="flow-track">
          {stages.map((s, i) => {
            const next = stages[i + 1];
            return (
              <li key={s.key} className={`flow-stage ${s.count > 0 ? 'has' : ''}`}>
                <Link href={s.href} className="flow-node">
                  <AnimatedNumber value={s.count} className="flow-count" />
                  <span>{s.label}</span>
                </Link>
                {next && (
                  <span className={`flow-link ${s.count > 0 ? 'is-live' : ''}`} aria-hidden>
                    <svg viewBox="0 0 100 8" preserveAspectRatio="none">
                      <line x1="0" y1="4" x2="100" y2="4" className="flow-line" />
                    </svg>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
