'use client';

import { ArrowRight, Paperclip } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { formatINR, formatWhen } from '../../lib/format';
import { invoicesFor, orderAmount, retailerById } from '../../lib/domain/selectors';
import type { Order } from '../../lib/domain/types';
import { useDemo } from '../../lib/store/DemoProvider';
import { StatusBadge } from '../ui/Badge';
import { useRole } from '../shell/RoleContext';

export function useInvoices() {
  const { state } = useDemo();
  return useMemo(() => invoicesFor(state), [state]);
}

const CHANNEL_LABEL = { retailer: 'Retailer app', salesman: 'Salesman', distributor: 'Counter' } as const;

export function OrdersTable({ orders, showAmount = true, showRetailer = true, empty }: { orders: Order[]; showAmount?: boolean; showRetailer?: boolean; empty?: React.ReactNode }) {
  const { state } = useDemo();
  const role = useRole();
  if (orders.length === 0) return <>{empty}</>;
  return (
    <div className="table-wrap">
      <table className="table table-cards">
        <thead>
          <tr>
            <th>Order</th>
            {showRetailer && <th>Retailer</th>}
            <th>Placed</th>
            <th className="num-col">Items</th>
            {showAmount && <th className="num-col">Amount</th>}
            <th>Status</th>
            <th className="sr-only">Open</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            const amt = orderAmount(state, o);
            return (
              <tr key={o.id}>
                <td data-label="Order">
                  <Link className="row-link" href={`/${role}/orders/${o.id}`}>
                    <b className="mono">{o.id}</b>
                  </Link>
                  <small>{CHANNEL_LABEL[o.channel]}</small>
                </td>
                {showRetailer && (
                  <td data-label="Retailer">
                    <b>{retailerById(state, o.retailerId)?.name}</b>
                    <small>{retailerById(state, o.retailerId)?.area}</small>
                  </td>
                )}
                <td data-label="Placed">{formatWhen(o.createdAt)}</td>
                <td data-label="Items" className="num-col">
                  {o.lines.length}
                </td>
                {showAmount && (
                  <td data-label="Amount" className="num-col">
                    <b className="num">{formatINR(amt.amount)}</b>
                    <small>{amt.final ? 'Invoiced' : 'Estimate'}</small>
                  </td>
                )}
                <td data-label="Status">
                  <StatusBadge status={o.status} />
                </td>
                <td className="go-col">
                  <Link className="row-go" href={`/${role}/orders/${o.id}`} aria-label={`Open ${o.id}`}>
                    <ArrowRight size={16} />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Attachment({ children }: { children: React.ReactNode }) {
  return (
    <span className="attach">
      <Paperclip size={12} aria-hidden /> {children}
    </span>
  );
}
