'use client';

import { AnimatePresence, m } from 'motion/react';
import { AlertTriangle, ArrowRight, Check, CircleHelp, Cpu, ExternalLink, Headphones, Keyboard, Languages, Mic, MicOff, RefreshCw, ShieldCheck, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AGENTS } from '../../lib/agent/agents';
import { useAgentStore, type ChatMessage } from '../../lib/agent/AgentProvider';
import { useVoiceAgent, type PersistentVoiceContext, type VoicePhase } from '../../lib/agent/useVoiceAgent';
import { priceCart } from '../../lib/domain/pricing';
import { retailerById } from '../../lib/domain/selectors';
import type { DemoState, Role } from '../../lib/domain/types';
import { formatINR, formatWhen, qtyLabel, toISODate } from '../../lib/format';
import { fadeUp, popover } from '../../lib/motion';
import { useDemo, type VoiceLanguage } from '../../lib/store/DemoProvider';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Magnetic } from '../ui/Magnetic';
import { Page, PageHeader } from '../ui/Layout';
import { useRole } from '../shell/RoleContext';
import { VoiceOrb, type OrbState } from './VoiceOrb';

const PHASE_LABEL: Record<VoicePhase, string> = {
  idle: 'Ready when you are',
  starting: 'Waiting for the microphone…',
  listening: 'Listening — your microphone is on',
  transcribing: 'Transcribing what you said…',
  thinking: 'Understanding your request…',
  awaiting: 'Waiting for your answer',
  executing: 'Applying the change…',
  speaking: 'Speaking',
  success: 'Done',
  error: 'That did not work',
};

const BUILDER: Record<Role, string | null> = { retailer: 'catalog', salesman: 'order-entry', distributor: null, delivery: null };

const STATUS_TONE = { info: 'neutral', success: 'good', clarify: 'warn', confirm: 'info', refused: 'bad', error: 'bad', cancelled: 'neutral' } as const;
const STATUS_LABEL = { info: 'Answer', success: 'Done', clarify: 'Question', confirm: 'Needs your OK', refused: 'Not allowed', error: 'Could not do it', cancelled: 'Cancelled' } as const;

export function VoiceDesk({ persistence }: { persistence?: PersistentVoiceContext } = {}) {
  const role = useRole();
  const router = useRouter();
  const agent = AGENTS[role];
  const v = useVoiceAgent(role, persistence);
  const demo = useDemo();
  const store = useAgentStore();
  const session = store.session(role);
  const [text, setText] = useState('');
  const logRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [v.messages.length]);
  useEffect(() => {
    // Let the reply finish through Piper before leaving the voice desk; navigation
    // during playback unmounts the audio controller and cuts off the summary.
    if (role === 'retailer' && v.phase !== 'speaking' && v.lastReply?.tool === 'list_schemes' && v.lastReply.status === 'info' && v.lastReply.href === '/retailer/offers') router.push('/retailer/offers');
  }, [role, v.lastReply, v.phase, router]);

  const listening = v.phase === 'listening';
  const orbState: OrbState = v.phase === 'starting' ? 'idle' : v.phase;
  const micDisabled = v.stt.engine === 'none';
  const toggle = () => (listening || v.phase === 'starting' ? v.stopListening() : v.listen());

  return (
    <Page className="voice-page">
      <PageHeader
        eyebrow={`Voice assistant · ${role}`}
        title="Speak your orders, stock checks, and deliveries"
        detail="Speak or type naturally in Hindi, Hinglish, or English. SUTR shows what it understood and always asks for your OK before changing any order or stock count."
      />

      <section className={`stage stage-${orbState}`} aria-label="Voice assistant">
        <div className="stage-grain" aria-hidden />
        <div className="stage-status" aria-live="polite">
          <span className={`mic-indicator ${v.micOn ? 'on' : ''}`} aria-hidden />
          <span>{v.phase === 'awaiting' && v.pending?.kind === 'confirm' ? 'Waiting for your confirmation' : PHASE_LABEL[v.phase]}</span>
          {(listening || v.speaking) && (
            <span className={`voice-eq ${listening ? 'is-listening' : 'is-speaking'}`} aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
        </div>

        <VoiceOrb state={orbState} level={v.level} label={`Voice status: ${PHASE_LABEL[v.phase].toLowerCase()}`} />

        <div className="stage-transcript" aria-live="polite">
          {listening ? (
            <p className="transcript live">{v.interim || <span className="placeholder">Listening… try “das carton Maggi bhej do”</span>}</p>
          ) : v.interim && (v.phase === 'transcribing' || v.phase === 'thinking') ? (
            <p className="transcript">“{v.interim}”</p>
          ) : v.lastReply && v.phase !== 'idle' ? (
            <p className="transcript reply">{v.lastReply.text}</p>
          ) : (
            <p className="transcript placeholder">Tap the microphone or type below to start</p>
          )}
        </div>

        <div className="stage-controls">
          <Magnetic>
            <button
              className={`mic-btn ${listening ? 'is-on' : ''}`}
              onClick={toggle}
              disabled={micDisabled || v.phase === 'transcribing' || v.phase === 'thinking' || v.phase === 'executing'}
              aria-pressed={listening}
              aria-label={listening ? 'Stop listening' : 'Start speaking'}
            >
              <span className="mic-btn-ring" aria-hidden />
              {listening ? <Square size={22} fill="currentColor" /> : micDisabled ? <MicOff size={24} /> : <Mic size={26} />}
            </button>
          </Magnetic>
          <label className="lang-select">
            <Languages size={14} aria-hidden />
            <select aria-label="Speech language" value={demo.prefs.language} onChange={(e) => demo.setPrefs({ language: e.target.value as VoiceLanguage })} disabled={listening}>
              <option value="auto">Auto · Hindi / Hinglish / English</option>
              <option value="hi-IN">Hindi · Hinglish</option>
              <option value="en-IN">English (India)</option>
            </select>
          </label>
          <button className="stage-chip-btn" onClick={() => demo.setPrefs({ muted: !demo.prefs.muted })} aria-pressed={demo.prefs.muted} aria-label={demo.prefs.muted ? 'Unmute spoken replies' : 'Mute spoken replies'} disabled={v.tts.engine === 'none'}>
            {demo.prefs.muted || v.tts.engine === 'none' ? <VolumeX size={16} /> : <Volume2 size={16} />}
            <span>{demo.prefs.muted ? 'Muted' : 'Voice on'}</span>
          </button>
          {v.speaking && (
            <button className="stage-chip-btn is-live" onClick={v.stopSpeaking} aria-label="Stop speaking">
              <Square size={13} fill="currentColor" />
              <span>Stop</span>
            </button>
          )}
        </div>

        <div className="engine-line" aria-label="Engines in use">
          <span title={v.stt.engine === 'none' ? v.stt.reason : v.stt.disclosure}><Mic size={12} aria-hidden /> Hears: {v.stt.engine === 'none' ? 'unavailable' : v.stt.label}</span>
          <span title={v.health?.llm.ok ? 'Intent extraction by a local model' : v.health?.llm.error}><Cpu size={12} aria-hidden /> Understands: {v.health?.llm.ok ? `${v.health.llm.model} · local AI` : 'fallback parser (no AI)'}</span>
          <span><Headphones size={12} aria-hidden /> Speaks: {v.tts.engine === 'none' ? 'text only' : v.tts.label}</span>
        </div>

        {v.error && (
          <m.div className="stage-error" role="alert" variants={popover} initial="hidden" animate="show">
            <AlertTriangle size={16} aria-hidden />
            <span>{v.error}</span>
            <button onClick={v.dismissError} aria-label="Dismiss message"><X size={14} /></button>
          </m.div>
        )}
        {v.ttsNote && <p className="stage-support">{v.ttsNote}</p>}
        {v.stt.engine === 'none' && !v.error && <p className="stage-support"><Keyboard size={14} aria-hidden /> {v.stt.reason}</p>}
        {v.stt.engine === 'browser' && <p className="stage-support"><ShieldCheck size={13} aria-hidden /> {v.stt.disclosure}</p>}

        {v.timings && <TimingLine t={v.timings} tts={v.ttsTimings} />}
        <form className="type-row" onSubmit={(e) => { e.preventDefault(); const t = text; setText(''); void v.submit(t, 'typed'); }}>
          <label className="sr-only" htmlFor="voice-text">Type a request</label>
          <input id="voice-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="…or type a request, e.g. das carton Maggi bhej do" autoComplete="off" disabled={v.phase === 'thinking' || v.phase === 'executing'} />
          <button type="submit" aria-label="Send request" disabled={!text.trim() || v.phase === 'thinking' || v.phase === 'executing'}><ArrowRight size={18} /></button>
        </form>
        <p className="stage-foot"><ShieldCheck size={13} aria-hidden /> Nothing changes until you confirm. {persistence ? 'The authenticated PostgreSQL transaction validates stock and saves the order. Voice context stays in this session; no audio is saved.' : 'Records live only in this demo session. No audio is saved.'}</p>
      </section>

      <AnimatePresence>
        {v.pending && (
          <m.section className={`pending pending-${v.pending.kind}`} variants={fadeUp} initial="hidden" animate="show" exit={{ opacity: 0 }} aria-label={v.pending.kind === 'confirm' ? 'Confirmation needed' : 'Question from the agent'}>
            <CircleHelp size={20} aria-hidden />
            <div>
              <b>{v.pending.kind === 'confirm' ? 'Please confirm' : 'One question'}</b>
              <p>{v.pending.text}</p>
              {v.pending.kind === 'clarify' && v.pending.options && (
                <div className="chips" role="group" aria-label="Quick answers">
                  {v.pending.options.map((o) => <button key={o} className="chip" onClick={() => void v.submit(o, 'typed')}>{o}</button>)}
                </div>
              )}
            </div>
            {v.pending.kind === 'confirm' && (
              <div className="pending-actions">
                <Button variant="ghost" onClick={() => void v.submit('cancel', 'tap')}>Cancel</Button>
                <Button variant="primary" icon={<Check size={16} />} onClick={() => void v.submit('confirm', 'tap')}>Confirm</Button>
              </div>
            )}
          </m.section>
        )}
      </AnimatePresence>

      <div className="examples">
        <b>Try saying</b>
        {agent.suggestions.map((t) => (
          <button key={t} className="chip" onClick={() => void v.submit(t, 'typed')} disabled={v.phase === 'thinking' || v.phase === 'executing'}>“{t}”</button>
        ))}
      </div>

      <div className="voice-grid">
        <section className="understood convo" aria-label="Conversation">
          <div className="understood-head">
            <div>
              <div className="eyebrow">CONVERSATION · {agent.name.toUpperCase()}</div>
              <h2 className="panel-title">This session</h2>
            </div>
            {v.messages.length > 0 && <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={v.clearConversation}>Clear</Button>}
          </div>
          {v.messages.length === 0 ? (
            <p className="muted">Nothing yet. Say or type a request. Follow-ups work: “aur 5 Fortune oil add kar do”, “haan”, “nahi”, “naya order”.</p>
          ) : (
            <ul className="chat" ref={logRef}>
              {v.messages.map((msg) => <Bubble key={msg.id} msg={msg} onSpeak={v.speakAgain} canSpeak={v.tts.engine !== 'none'} />)}
            </ul>
          )}
        </section>

        <div className="voice-side">
          <WorkingContext role={role} state={persistence?.state ?? demo.state} persistent={Boolean(persistence)} />
          <EnginePanel v={v} />
          {!persistence && <RecentActivity />}
        </div>
      </div>
    </Page>
  );
}

const sec = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

/** Honest per-turn timings: what each stage actually took on this turn. */
function TimingLine({ t, tts }: { t: NonNullable<ReturnType<typeof useVoiceAgent>['timings']>; tts: { genMs?: number; roundTripMs: number } | null }) {
  const parts: string[] = [];
  if (t.captureMs !== undefined) parts.push(`audio ${sec(t.captureMs)}`);
  if (t.sttModelMs !== undefined) parts.push(`speech→text ${sec(t.sttModelMs)}${t.sttRoundTripMs !== undefined ? ` (round trip ${sec(t.sttRoundTripMs)})` : ''}`);
  if (t.inferenceMs > 0) parts.push(`AI model ${sec(t.inferenceMs)}`);
  else if (t.fallbackMs > 0 || t.engineMs >= 0) parts.push(`parser ${sec(t.fallbackMs)} · no model call`);
  parts.push(`action ${sec(t.toolMs)}`);
  parts.push(`request→reply ${sec(t.submitToReplyMs)}`);
  if (tts) parts.push(`voice ${tts.genMs !== undefined ? `${sec(tts.genMs)} (round trip ${sec(tts.roundTripMs)})` : `round trip ${sec(tts.roundTripMs)}`}`);
  return <p className="timing-line" aria-label="Timings for the last request">Last request: {parts.join(' · ')}</p>;
}

function Bubble({ msg, onSpeak, canSpeak }: { msg: ChatMessage; onSpeak: () => void; canSpeak: boolean }) {
  if (msg.from === 'user') {
    return (
      <li className="bubble bubble-user">
        <p>{msg.text}</p>
        <small>{msg.source === 'voice' ? 'Spoken' : 'Typed'} · {formatWhen(new Date(msg.at).toISOString())}</small>
      </li>
    );
  }
  const r = msg.reply!;
  return (
    <li className={`bubble bubble-agent is-${r.status}`}>
      <div className="bubble-head">
        <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
        {r.usedFallback ? (
          <span className="provenance warn" title={r.fallbackReason}>Fallback parser — AI model unavailable</span>
        ) : (
          <span className="provenance">{r.provider === 'postgres' ? 'PostgreSQL · transaction confirmed' : r.provider === 'engine' ? 'confirmed action' : r.provider === 'context' ? 'follow-up (no model call)' : r.provider === 'rules (fast path)' ? 'rules · no model call' : r.provider.replace('ollama:', '') + ' · local AI'}</span>
        )}
      </div>
      <p>{msg.text}</p>
      <div className="bubble-foot">
        {r.href && <Link href={r.href} className="text-link"><ExternalLink size={12} aria-hidden /> Open {r.recordId ?? 'it'}</Link>}
        {canSpeak && <button className="text-link as-btn" onClick={onSpeak}>Hear again</button>}
        {r.usedFallback && r.fallbackReason && <small className="warn-text">{r.fallbackReason}</small>}
      </div>
    </li>
  );
}

function WorkingContext({ role, state, persistent }: { role: Role; state: DemoState; persistent: boolean }) {
  const demo = useDemo();
  const router = useRouter();
  const store = useAgentStore();
  const { draft, delivery, focus } = store.session(role);
  const priced = draft ? priceCart(draft.lines, state.products, state.schemes, toISODate(new Date())) : null;
  const order = delivery ? state.orders.find((o) => o.id === delivery.orderId) : undefined;
  const retailer = draft?.retailerId ? retailerById(state, draft.retailerId) : focus.retailerId ? retailerById(state, focus.retailerId) : undefined;
  const page = persistent ? null : BUILDER[role];
  return (
    <section className="recent" aria-label="Working draft">
      <div className="eyebrow">WORKING CONTEXT</div>
      <h2 className="panel-title">{delivery ? 'Delivery being recorded' : 'Order draft'}</h2>
      {!priced?.lines.length && !delivery ? (
        <p className="muted">No draft. The agent remembers the draft, the shop and the product you are talking about for this session only.</p>
      ) : delivery && order ? (
        <ul className="mini-lines">
          {order.lines.map((l) => {
            const p = state.products.find((x) => x.id === l.productId)!;
            const got = delivery.delivered[l.productId] ?? l.qty;
            return <li key={l.productId}>{p.name}: {got} of {l.qty} delivered{l.qty - got > 0 ? ` · ${l.qty - got} ${delivery.reasons[l.productId] ?? 'short'}` : ''}</li>;
          })}
          {delivery.note && <li>Note: {delivery.note}</li>}
        </ul>
      ) : (
        <>
          {retailer && role !== 'retailer' && <p className="muted">For <b>{retailer.name}</b></p>}
          <ul className="mini-lines">
            {priced!.lines.map((l) => <li key={l.productId}>{qtyLabel(l.qty, l.unit)} · {l.name}{l.freeQty ? ` (+${l.freeQty} free)` : ''} <b className="num">{formatINR(l.amount)}</b></li>)}
          </ul>
          <div className="review-total"><span>Draft total</span><b className="num">{formatINR(priced!.subtotal)}</b></div>
          {page && (
            <Button variant="secondary" size="sm" iconAfter={<ArrowRight size={14} />} onClick={() => { demo.setDraft({ cart: draft!.lines, retailerId: draft!.retailerId, source: 'voice' }); router.push(`/${role}/${page}`); }}>Open in order screen</Button>
          )}
        </>
      )}
    </section>
  );
}

function EnginePanel({ v }: { v: ReturnType<typeof useVoiceAgent> }) {
  const h = v.health;
  const row = (ok: boolean | undefined, label: string, detail: string) => (
    <li className={ok ? 'ok' : 'down'}>
      <i aria-hidden />
      <span><b>{label}</b><small>{detail}</small></span>
    </li>
  );
  return (
    <section className="recent engines" aria-label="Voice engines">
      <div className="eyebrow">VOICE ENGINES</div>
      <h2 className="panel-title">What is running</h2>
      <ul>
        {row(h?.llm.ok, 'AI model', h ? (h.llm.ok ? `${h.llm.model} via Ollama · local` : h.llm.error ?? 'Not available — using the fallback parser') : 'Checking…')}
        {row(h?.stt.ok, 'Speech recognition', h ? (h.stt.ok ? `${h.stt.engine}` : h.stt.error ?? 'Not running') : 'Checking…')}
        {row(h?.tts.ok, 'Speech output', h ? (h.tts.ok ? `${h.tts.engine}` : (v.tts.engine === 'browser' ? 'Using the system voice' : h.tts.error ?? 'Not running')) : 'Checking…')}
      </ul>
      {h && (!h.llm.ok || !h.stt.ok) && (
        <p className="muted setup-hint">Start the local services in two Terminal tabs: <code>ollama serve</code> and <code>services/voice/run.sh</code>. See VOICE_ARCHITECTURE.md.</p>
      )}
      <Button variant="ghost" size="sm" icon={<RefreshCw size={13} />} loading={v.healthChecking} onClick={v.refreshHealth}>Check again</Button>
    </section>
  );
}

function RecentActivity() {
  const { state } = useDemo();
  const role = useRole();
  const list = state.voiceActivity.filter((a) => a.role === role);
  return (
    <section className="recent" aria-label="Recent voice activity">
      <div className="eyebrow">RECENT VOICE ACTIVITY</div>
      <h2 className="panel-title">Log</h2>
      {list.length === 0 ? (
        <p className="muted">Requests will be listed here. Nothing is stored beyond this browser tab.</p>
      ) : (
        <ul>
          {list.map((a) => (
            <li key={a.id}>
              <div className="log-row">
                <b>“{a.transcript}”</b>
                <small>{a.intent} · {a.outcome} · {formatWhen(a.at)}</small>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
