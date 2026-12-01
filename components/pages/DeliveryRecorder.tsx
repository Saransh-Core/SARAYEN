'use client';

import { AlertTriangle, CheckCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { recordDelivery, validateDelivery, type DeliveryInputLine } from '../../lib/domain/actions';
import { buildInvoice } from '../../lib/domain/invoice';
import type { Order, ShortfallReason } from '../../lib/domain/types';
import { formatINR, qtyLabel } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { SelectField, Stepper, TextAreaField } from '../ui/Field';
import { useToast } from '../ui/Toast';

const REASONS: { value: ShortfallReason; label: string; help: string }[] = [
  { value: 'missing', label: 'Missing', help: 'Not on the truck — written off from stock' },
  { value: 'damaged', label: 'Damaged', help: 'Broken in transit — written off from stock' },
  { value: 'refused', label: 'Refused by shop', help: 'Comes back and returns to stock' },
];

/**
 * The delivery person records what was ACTUALLY handed over. The invoice preview updates
 * live so everyone can see that billing follows delivered quantities, not ordered ones.
 */
export function DeliveryRecorder({ order }: { order: Order }) {
  const { state, run } = useDemo();
  const toast = useToast();
  const [rows, setRows] = useState<DeliveryInputLine[]>(() =>
    order.lines.map((l) => ({ productId: l.productId, deliveredQty: l.qty, deliveredFreeQty: l.freeQty })),
  );
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const error = validateDelivery(order, rows);
  const update = (productId: string, patch: Partial<DeliveryInputLine>) => setRows((cur) => cur.map((r) => (r.productId === productId ? { ...r, ...patch } : r)));

  const preview = useMemo(() => {
    if (error) return null;
    const lines = order.lines.map((line) => {
      const d = rows.find((r) => r.productId === line.productId)!;
      const short = line.qty - d.deliveredQty + (line.freeQty - d.deliveredFreeQty);
      return {
        productId: line.productId,
        deliveredQty: d.deliveredQty,
        deliveredFreeQty: d.deliveredFreeQty,
        shortfallQty: line.qty - d.deliveredQty,
        shortfallFreeQty: line.freeQty - d.deliveredFreeQty,
        reason: short > 0 ? d.reason : undefined,
      };
    });
    return buildInvoice({ ...order, status: 'delivered', delivery: { lines, note, recordedAt: new Date().toISOString(), recordedById: 'preview' } }, state.products, state.schemes);
  }, [error, rows, note, order, state.products, state.schemes]);

  const anyShort = order.lines.some((l) => {
    const d = rows.find((r) => r.productId === l.productId)!;
    return l.qty - d.deliveredQty + (l.freeQty - d.deliveredFreeQty) > 0;
  });

  const submit = () => {
    setSubmitting(true);
    const r = run((s) => recordDelivery(s, order.id, rows, note, PERSONAS.delivery.name, PERSONAS.delivery.scopeId!));
    setSubmitting(false);
    if (!r.ok) {
      toast.error('Could not record delivery', r.error);
      setConfirm(false);
      return;
    }
    setConfirm(false);
    toast.success('Delivery recorded', `${order.id} is now delivered and the invoice follows what you handed over.`);
  };

  return (
    <section className="panel recorder" aria-labelledby="rec-title">
      <div className="panel-head">
        <div>
          <div className="eyebrow">Record what was delivered</div>
          <h2 className="panel-title" id="rec-title">Actual quantities</h2>
        </div>
      </div>
      <div className="panel-body">
        <p className="muted">Start from what was ordered, then lower any quantity that did not reach the shop. Billing follows these numbers.</p>
        <ul className="recorder-list">
          {order.lines.map((line) => {
            const p = state.products.find((x) => x.id === line.productId)!;
            const d = rows.find((r) => r.productId === line.productId)!;
            const short = line.qty - d.deliveredQty + (line.freeQty - d.deliveredFreeQty);
            return (
              <li key={line.productId} className={short > 0 ? 'has-short' : ''}>
                <div className="recorder-head">
                  <b>{p.name}</b>
                  <small>Ordered {qtyLabel(line.qty, p.unit)}{line.freeQty ? ` + ${line.freeQty} free` : ''}</small>
                </div>
                <div className="recorder-controls">
                  <div>
                    <span className="label">Delivered</span>
                    <Stepper label={`${p.name} delivered`} value={d.deliveredQty} min={0} max={line.qty} onChange={(n) => update(line.productId, { deliveredQty: n })} />
                  </div>
                  {line.freeQty > 0 && (
                    <div>
                      <span className="label">Free units delivered</span>
                      <Stepper label={`${p.name} free units delivered`} value={d.deliveredFreeQty} min={0} max={line.freeQty} onChange={(n) => update(line.productId, { deliveredFreeQty: n })} />
                    </div>
                  )}
                  {short > 0 && (
                    <SelectField label={`Why ${short} short?`} value={d.reason ?? ''} onChange={(e) => update(line.productId, { reason: (e.target.value || undefined) as ShortfallReason | undefined })} error={!d.reason ? 'Choose a reason' : undefined}>
                      <option value="">Select reason…</option>
                      {REASONS.map((r) => (
                        <option key={r.value} value={r.value}>{r.label} — {r.help}</option>
                      ))}
                    </SelectField>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        <TextAreaField label="Delivery note" hint="Optional — for example, “Shop closed early”." value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={240} />

        <div className="invoice-preview" aria-live="polite">
          {error && !preview ? (
            <span className="inline-alert"><AlertTriangle size={15} aria-hidden /> {error}</span>
          ) : preview ? (
            <>
              <div>
                <small>Invoice will be</small>
                <b className="num big">{formatINR(preview.total)}</b>
              </div>
              <div>
                <small>Ordered value</small>
                <span className="num">{formatINR(preview.orderedTotal)}</span>
              </div>
              <div>
                <small>Adjustment</small>
                <span className="num">{preview.adjustment === 0 ? 'None' : `${preview.adjustment > 0 ? '−' : '+'}${formatINR(Math.abs(preview.adjustment))}`}</span>
              </div>
            </>
          ) : null}
        </div>
        {preview && preview.notes.filter((n) => !n.startsWith('Delivery note')).map((n) => (
          <p key={n} className="inline-alert warn"><AlertTriangle size={15} aria-hidden /> {n}</p>
        ))}

        <div className="form-actions">
          <Button variant="primary" size="lg" icon={<CheckCheck size={17} />} disabled={Boolean(error)} onClick={() => setConfirm(true)}>
            {anyShort ? 'Review discrepancy' : 'Review and complete'}
          </Button>
        </div>
      </div>

      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Confirm delivery"
        eyebrow={anyShort ? 'DELIVERY WITH DISCREPANCY' : 'DELIVERY'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Go back</Button>
            <Button variant="primary" loading={submitting} onClick={submit}>Confirm delivery</Button>
          </>
        }
      >
        <p>Once confirmed, {order.id} becomes <b>delivered</b> and the invoice is created from these quantities.</p>
        <ul className="mini-lines">
          {order.lines.map((l) => {
            const p = state.products.find((x) => x.id === l.productId)!;
            const d = rows.find((r) => r.productId === l.productId)!;
            const short = l.qty - d.deliveredQty + (l.freeQty - d.deliveredFreeQty);
            return (
              <li key={l.productId}>
                {p.name}: {d.deliveredQty} of {l.qty} delivered{l.freeQty ? `, ${d.deliveredFreeQty} of ${l.freeQty} free` : ''}
                {short > 0 && <em> · {short} short ({d.reason})</em>}
              </li>
            );
          })}
        </ul>
        {preview && <p>Invoice total: <b className="num">{formatINR(preview.total)}</b></p>}
        {note && <p className="muted">Note: {note}</p>}
      </Dialog>
    </section>
  );
}
