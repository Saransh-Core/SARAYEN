'use client';

import { AnimatePresence, m } from 'motion/react';
import type { OrderStatus } from '../../lib/domain/types';
import { STATUS_LABEL, STATUS_TONE, type StatusTone } from '../../lib/domain/selectors';

export function Badge({ tone = 'neutral', children }: { tone?: StatusTone; children: React.ReactNode; dot?: boolean }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

/** Crossfades when the status changes so state changes are noticed, not jarring. */
export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span className="status-swap">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span key={status} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={{ duration: 0.16 }}>
          <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>
        </m.span>
      </AnimatePresence>
    </span>
  );
}
