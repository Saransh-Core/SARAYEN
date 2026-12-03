'use client';

import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { OrderStatus } from '../../lib/domain/types';
import { STATUS_LABEL, STATUS_TONE, type StatusTone } from '../../lib/domain/selectors';

function ToneIcon({ tone }: { tone: StatusTone }) {
  switch (tone) {
    case 'good':
      return <CheckCircle2 size={13} strokeWidth={2.2} aria-hidden />;
    case 'warn':
      return <AlertTriangle size={13} strokeWidth={2.2} aria-hidden />;
    case 'bad':
      return <XCircle size={13} strokeWidth={2.2} aria-hidden />;
    case 'info':
      return <Info size={13} strokeWidth={2.2} aria-hidden />;
    default:
      return null;
  }
}

export function Badge({ tone = 'neutral', children, showIcon = true }: { tone?: StatusTone; children: React.ReactNode; dot?: boolean; showIcon?: boolean }) {
  return (
    <span className={`badge badge-${tone}`}>
      {showIcon && <ToneIcon tone={tone} />}
      <span>{children}</span>
    </span>
  );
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
