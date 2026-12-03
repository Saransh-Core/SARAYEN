'use client';

import { ArrowRight, Pause, Play, Plus, Sparkles, StopCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createScheme, previewScheme, setSchemeStatus, validateScheme, type SchemeInput } from '../../lib/domain/actions';
import { isSchemeLive } from '../../lib/domain/pricing';
import type { Scheme } from '../../lib/domain/types';
import { formatDate, formatINR, toISODate } from '../../lib/format';
import { useDemo } from '../../lib/store/DemoProvider';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, TextField } from '../ui/Field';
import { Page, PageHeader, Panel } from '../ui/Layout';
import { useToast } from '../ui/Toast';
import { useRouter } from 'next/navigation';
import { useRole } from '../shell/RoleContext';

function describe(s: Pick<Scheme, 'buyQty' | 'freeQty' | 'repeating'>, unit: string, name: string) {
  return `Buy ${s.buyQty} ${name}${s.buyQty === 1 ? '' : ''}, get ${s.freeQty} ${unit}${s.freeQty === 1 ? '' : 's'} free${s.repeating ? ` on every ${s.buyQty}` : ''}`;
}

function schemeState(s: Scheme, today: string): { tone: 'good' | 'warn' | 'neutral' | 'info'; label: string } {
  if (s.status === 'ended') return { tone: 'neutral', label: 'Ended' };
  if (s.status === 'paused') return { tone: 'warn', label: 'Paused' };
  if (today < s.startsOn) return { tone: 'info', label: 'Scheduled' };
  if (today > s.endsOn) return { tone: 'neutral', label: 'Expired' };
  return { tone: 'good', label: 'Active' };
}

export function SchemesPage() {
  const { state, run } = useDemo();
  const toast = useToast();
  const today = toISODate(new Date());
  const [creating, setCreating] = useState(false);
  const usage = (id: string) => state.orders.filter((o) => o.status !== 'cancelled' && o.lines.some((l) => l.schemeId === id)).length;
  const freeGiven = (id: string) => state.orders.filter((o) => o.status !== 'cancelled').reduce((n, o) => n + o.lines.filter((l) => l.schemeId === id).reduce((a, l) => a + l.freeQty, 0), 0);

  const setStatus = (s: Scheme, status: Scheme['status']) => {
    const r = run((st) => setSchemeStatus(st, s.id, status));
    if (r.ok) toast.success(status === 'paused' ? 'Offer paused' : status === 'ended' ? 'Offer ended' : 'Offer resumed', 'New orders follow this immediately.');
  };

  return (
    <Page>
      <PageHeader eyebrow="TRADE PROGRAMMES" title="Schemes" detail="Buy X, get Y free. Retailers see live offers instantly and the free units are added to their order automatically." actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>Create offer</Button>} />
      {state.schemes.length === 0 ? (
        <EmptyState kind="offers" title="No offers yet" detail="Create a Buy X Get Y Free offer and retailers can order through it right away." action={<Button variant="primary" onClick={() => setCreating(true)}>Create an offer</Button>} />
      ) : (
        <ul className="scheme-list">
          {state.schemes.map((s) => {
            const p = state.products.find((x) => x.id === s.productId)!;
            const st = schemeState(s, today);
            return (
              <li key={s.id} className={`scheme-record ${st.label === 'Active' ? 'is-live' : ''}`}>
                <span className="scheme-star" aria-hidden>✳</span>
                <div className="scheme-main">
                  <div className="eyebrow">{formatDate(s.startsOn)} – {formatDate(s.endsOn)}</div>
                  <h2>{describe(s, p.unit, p.name)}</h2>
                  <p>Applies to <b>{p.name}</b>. {s.repeating ? 'Repeats for every full multiple.' : 'One free reward per order.'} Used on {usage(s.id)} {usage(s.id) === 1 ? 'order' : 'orders'} · {freeGiven(s.id)} free {p.unit}s granted.</p>
                </div>
                <div className="scheme-side">
                  <Badge tone={st.tone}>{st.label}</Badge>
                  <div className="scheme-actions">
                    {s.status === 'active' && <Button size="sm" variant="secondary" icon={<Pause size={14} />} onClick={() => setStatus(s, 'paused')}>Pause</Button>}
                    {s.status === 'paused' && <Button size="sm" variant="secondary" icon={<Play size={14} />} onClick={() => setStatus(s, 'active')}>Resume</Button>}
                    {s.status !== 'ended' && <Button size="sm" variant="ghost" icon={<StopCircle size={14} />} onClick={() => setStatus(s, 'ended')}>End</Button>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <CreateOffer open={creating} onClose={() => setCreating(false)} />
    </Page>
  );
}

function CreateOffer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, run } = useDemo();
  const toast = useToast();
  const today = toISODate(new Date());
  const inTwoWeeks = toISODate(new Date(Date.now() + 14 * 86_400_000));
  const [f, setF] = useState({ productId: state.products[0]?.id ?? '', buyQty: '10', freeQty: '1', repeating: false, startsOn: today, endsOn: inTwoWeeks });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [trial, setTrial] = useState('25');

  const input: SchemeInput = { productId: f.productId, buyQty: Number(f.buyQty), freeQty: Number(f.freeQty), repeating: f.repeating, startsOn: f.startsOn, endsOn: f.endsOn };
  const product = state.products.find((p) => p.id === f.productId);
  const valid = useMemo(() => Object.keys(validateScheme(input, state)).length === 0, [input, state]);
  const trialQty = Math.max(0, Math.floor(Number(trial) || 0));
  const result = previewScheme(input, trialQty);
  const discount = trialQty > 0 && product ? Math.round((result.free / (trialQty + result.free)) * 100) : 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateScheme(input, state);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const r = run((s) => createScheme(s, input));
    if (!r.ok) return toast.error('Could not create offer', r.error);
    toast.success('Offer is live', 'Retailers can see it now and free units apply to their orders.');
    onClose();
  };
  const set = (k: 'productId' | 'buyQty' | 'freeQty' | 'startsOn' | 'endsOn') => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Dialog open={open} onClose={onClose} title="Create an offer" eyebrow="BUY X GET Y FREE" size="lg" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="scheme-form" disabled={!valid && Object.keys(errors).length > 0}>Publish offer</Button></>}>
      <form id="scheme-form" onSubmit={submit} className="form-grid" noValidate>
        <SelectField label="Eligible product" value={f.productId} onChange={set('productId')} error={errors.productId} className="span-2" data-autofocus>
          {state.products.map((p) => <option key={p.id} value={p.id}>{p.name} · {formatINR(p.price)} per {p.unit}</option>)}
        </SelectField>
        <TextField label="Buy quantity" inputMode="numeric" value={f.buyQty} onChange={set('buyQty')} error={errors.buyQty} />
        <TextField label="Free quantity" inputMode="numeric" value={f.freeQty} onChange={set('freeQty')} error={errors.freeQty} />
        <TextField label="Starts" type="date" value={f.startsOn} onChange={set('startsOn')} error={errors.startsOn} />
        <TextField label="Ends" type="date" value={f.endsOn} onChange={set('endsOn')} error={errors.endsOn} />
        <label className="check span-2">
          <input type="checkbox" checked={f.repeating} onChange={(e) => setF({ ...f, repeating: e.target.checked })} />
          <span><b>Repeat for every {f.buyQty || 'X'} bought</b><small>Off: one reward per order. On: buy 25, get 2 free (when buying in 10s).</small></span>
        </label>
        <div className="scheme-calc span-2" aria-live="polite">
          <div className="eyebrow"><Sparkles size={12} aria-hidden /> Try it</div>
          <label>If a retailer orders <input aria-label="Trial quantity" inputMode="numeric" value={trial} onChange={(e) => setTrial(e.target.value.replace(/\D/g, ''))} /> {product?.unit ?? 'unit'}s…</label>
          <p>
            {result.qualifies ? <>they pay for <b>{trialQty}</b> and receive <b>{result.free} free</b>{product ? <> — worth <b>{formatINR(result.free * product.price)}</b> (about {discount}% off)</> : null}.</> : <>they do not qualify yet (minimum {f.buyQty || '—'}).</>}
          </p>
        </div>
      </form>
    </Dialog>
  );
}

export function OffersPage({ postgres = false }: { postgres?: boolean } = {}) {
  const role = useRole();
  const { state, setDraft } = useDemo();
  const router = useRouter();
  const [pgRows,setPgRows]=useState<Array<{id:string;product_id:string;name:string;description:string;offer_type:string;buy_quantity:number;free_quantity:number;discount_percent:number;starts_at:string;ends_at:string;product_name:string;unit:string}>>([]);
  const [pgLoading,setPgLoading]=useState(true); const [pgError,setPgError]=useState(''); const [retry,setRetry]=useState(0);
  useEffect(()=>{if(!postgres)return; let live=true; (async()=>{try{const s=await fetch('/api/local/session');if(!s.ok)throw new Error('Sign in to view offers.');const j=await s.json();const m=j.memberships?.find((x:{role:string})=>x.role==='retailer');if(!m)throw new Error('Retailer membership required.');const q=new URLSearchParams({resource:'schemes',distributor_id:m.distributor_id});const r=await fetch(`/api/local/distribution?${q}`);const d=await r.json();if(!r.ok)throw new Error(d.error||'Could not load offers.');if(live)setPgRows(d.rows||[]);}catch(e){if(live)setPgError(e instanceof Error?e.message:'Could not load offers.');}finally{if(live)setPgLoading(false);}})();return()=>{live=false};},[postgres,retry]);
  if (postgres) return <Page><PageHeader eyebrow="POSTGRESQL · YOUR STORE" title="Offers & schemes" detail="Offers currently eligible for your retailer account." actions={<Button variant="secondary" onClick={()=>{setPgLoading(true);setPgError('');setRetry(x=>x+1)}}>Refresh</Button>} />{pgLoading?<Panel>Loading offers…</Panel>:pgError?<Panel title="Offers unavailable">{pgError}</Panel>:pgRows.length===0?<EmptyState kind="offers" title="No offers right now" detail="There are no active offers eligible for your store." action={<Button variant="primary" href="/retailer/catalog">Browse products</Button>} />:<ul className="scheme-list">{pgRows.map(s=><li key={s.id} className="scheme-record is-live"><div className="scheme-main"><div className="eyebrow">Valid {formatDate(String(s.starts_at).slice(0,10))} – {formatDate(String(s.ends_at).slice(0,10))}</div><h2>{s.name}</h2><p>{s.description} · {s.product_name} · {s.offer_type==='BUY_X_GET_Y_FREE'?`Buy ${s.buy_quantity}, get ${s.free_quantity} free`:`${s.discount_percent}% discount`}</p></div></li>)}</ul>}</Page>;
  const today = toISODate(new Date());
  const live = state.schemes.filter((s) => isSchemeLive(s, today));
  return (
    <Page>
      <PageHeader eyebrow="FOR YOUR STORE" title="Offers & schemes" detail="Buy a little more and get stock free. The free units are added to your order automatically." />
      {live.length === 0 ? (
        <EmptyState kind="offers" title="No offers right now" detail="When your distributor publishes an offer it will appear here." action={<Button variant="primary" href="/retailer/catalog">Browse products</Button>} />
      ) : (
        <ul className="scheme-list">
          {live.map((s) => {
            const p = state.products.find((x) => x.id === s.productId)!;
            return (
              <li key={s.id} className="scheme-record is-live">
                <span className="scheme-star" aria-hidden>✳</span>
                <div className="scheme-main">
                  <div className="eyebrow">Active · until {formatDate(s.endsOn)}</div>
                  <h2>{describe(s, p.unit, p.name)}</h2>
                  <p>{p.name} · {formatINR(p.price)} per {p.unit}. {s.repeating ? `Buy ${s.buyQty * 2} and get ${s.freeQty * 2} free.` : 'One free reward per order.'}</p>
                </div>
                <div className="scheme-side">
                  <Button variant="primary" iconAfter={<ArrowRight size={15} />} onClick={() => { setDraft({ cart: [{ productId: p.id, qty: Math.min(s.buyQty, p.stock) }], retailerId: 'r1', source: 'offer' }); router.push('/retailer/catalog'); }}>Order with this offer</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
