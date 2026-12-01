import { BadgeCheck, CheckCheck, ClipboardList, Package, PackageCheck, Truck, XCircle } from 'lucide-react';
import { STATUS_ORDER } from '../../lib/domain/actions';
import type { OrderStatus } from '../../lib/domain/types';

const STEPS: { status: OrderStatus; label: string; icon: typeof Package }[] = [
  { status: 'placed', label: 'Placed', icon: ClipboardList },
  { status: 'confirmed', label: 'Confirmed', icon: CheckCheck },
  { status: 'packing', label: 'Packing', icon: Package },
  { status: 'ready', label: 'Ready', icon: PackageCheck },
  { status: 'out_for_delivery', label: 'On the road', icon: Truck },
  { status: 'delivered', label: 'Delivered', icon: BadgeCheck },
];

/**
 * 2D order journey. Lightweight CSS motion: the connector fills as the order advances,
 * the active step breathes, packing and dispatch have their own small gestures.
 */
export function OrderProgress({ status, compact = false }: { status: OrderStatus; compact?: boolean }) {
  if (status === 'cancelled') {
    return (
      <div className="progress-cancelled" role="status">
        <XCircle size={18} aria-hidden /> This order was cancelled.
      </div>
    );
  }
  const current = STATUS_ORDER.indexOf(status);
  return (
    <ol className={`progress ${compact ? 'progress-compact' : ''}`} aria-label={`Order progress: ${STEPS[current].label}`}>
      {STEPS.map((s, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        const Icon = s.icon;
        return (
          <li key={s.status} className={`progress-step is-${state} step-${s.status}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="progress-node">
              <Icon size={compact ? 14 : 18} strokeWidth={1.8} aria-hidden />
            </span>
            <span className="progress-label">{s.label}</span>
            {i < STEPS.length - 1 && <span className="progress-seg" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}
