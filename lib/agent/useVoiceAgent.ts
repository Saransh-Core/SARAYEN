'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Role } from '../domain/types';
import type { DemoState } from '../domain/types';
import { useDemo } from '../store/DemoProvider';
import { chooseStt, chooseTts, ttsLanguage, type SttChoice, type TtsChoice, type VoiceHealth } from '../voice/engines';
import { recorderSupported, RecorderError, startRecording, type ActiveRecording } from '../voice/recorder';
import { useMicLevel } from '../voice/useMicLevel';
import { useSpeechOutput } from '../voice/useSpeechOutput';
import { SPEECH_ERRORS, useSpeechRecognition } from '../voice/useSpeechRecognition';
import { useVoiceHealth } from '../voice/useVoiceHealth';
import { useAgentStore, type ChatMessage } from './AgentProvider';
import { createApiProvider } from './clientProvider';
import { classifyAnswer } from './nlp';
import { runTurn } from './engine';
import { createRuleProvider } from './rules';
import type { AgentReply, AgentSession } from './types';
import type { ToolName } from './types';

/**
 * Voice-engine phases. Each one reflects something that is REALLY happening:
 *  listening    – the microphone stream is open and samples are flowing
 *  transcribing – audio is being converted to text
 *  thinking     – the intent is being extracted
 *  awaiting     – the agent asked a question or needs a yes/no
 *  executing    – a confirmed change is being applied through the domain functions
 *  speaking     – audio is playing
 *  success/error – brief result states
 */
export type VoicePhase = 'idle' | 'starting' | 'listening' | 'transcribing' | 'thinking' | 'awaiting' | 'executing' | 'speaking' | 'success' | 'error';

export interface TurnTimings {
  /** Length of the audio that was captured (not a latency). */
  captureMs?: number;
  /** Speech model time inside the local service, and the full browser→service round trip. */
  sttModelMs?: number;
  sttRoundTripMs?: number;
  inferenceMs: number;
  fallbackMs: number;
  toolMs: number;
  engineMs: number;
  /** From the moment the request was submitted to the moment the reply was ready. */
  submitToReplyMs: number;
}

let seq = 0;
const nid = () => `m${Date.now().toString(36)}${seq++}`;

export interface VoiceAgent {
  phase: VoicePhase;
  level: React.MutableRefObject<number>;
  /** True only while a microphone stream is genuinely open. */
  micOn: boolean;
  messages: ChatMessage[];
  lastReply: AgentReply | null;
  interim: string;
  error: string;
  stt: SttChoice;
  tts: TtsChoice;
  health: VoiceHealth | null;
  healthChecking: boolean;
  refreshHealth: () => void;
  ttsNote: string;
  listen: () => void;
  stopListening: () => void;
  submit: (text: string, source?: 'voice' | 'typed' | 'tap') => Promise<void>;
  speakAgain: () => void;
  stopSpeaking: () => void;
  clearConversation: () => void;
  dismissError: () => void;
  pending: { kind: 'confirm' | 'clarify'; text: string; options?: string[] } | null;
  speaking: boolean;
  timings: TurnTimings | null;
  ttsTimings: { genMs?: number; roundTripMs: number } | null;
}

export interface PersistentVoiceContext {
  state: DemoState;
  userId: string;
  distributorId: string;
  role: Role;
  /** Trusted session scope: retailer ID for retailers, authenticated user ID for delivery. */
  scopeId?: string;
  allowedTools: readonly ToolName[];
  onStockAdjusted?: (productId: string, onHand: number, reserved: number) => void;
}

function databaseConfirmationReply(role: Role, session: AgentSession, orderId: string, startedAt: number): AgentReply {
  const lang = session.lastLang;
  const text = lang === 'hi'
    ? `ऑर्डर ${orderId} PostgreSQL में सेव हो गया है। स्टॉक रिज़र्व कर दिया गया है।`
    : lang === 'hl'
      ? `Order ${orderId} PostgreSQL mein save ho gaya. Stock reserve ho gaya hai.`
      : `Order ${orderId} is saved in PostgreSQL. Stock has been reserved.`;
  const next = { ...session, draft: null, clarification: null, confirmation: null, focus: { ...session.focus, orderId } };
  return {
    status: 'success', text, speech: text, lang, tool: 'submit_order', provider: 'postgres', usedFallback: false,
    href: `/${role}/orders`, recordId: orderId,
    timings: { inferenceMs: 0, fallbackMs: 0, toolMs: Math.round(performance.now() - startedAt), engineMs: Math.round(performance.now() - startedAt) },
    session: next,
  };
}

function databaseStockAdjustmentReply(session: AgentSession, productName: string, delta: number, onHand: number, reserved: number, startedAt: number): AgentReply {
  const available = onHand - reserved;
  const lang = session.lastLang;
  const text = lang === 'hi'
    ? `${productName} का स्टॉक अपडेट हो गया। अब गोदाम में ${onHand}, रिज़र्व ${reserved}, और उपलब्ध ${available} हैं।`
    : lang === 'hl'
      ? `${productName} ka stock update ho gaya. Ab on-hand ${onHand}, reserved ${reserved}, available ${available} hai.`
      : `${productName} stock is updated by ${delta > 0 ? '+' : ''}${delta}. On-hand ${onHand}, reserved ${reserved}, available ${available}.`;
  return {
    status: 'success', text, speech: text, lang, tool: 'adjust_stock', provider: 'postgres', usedFallback: false,
    href: '/distributor/inventory', recordId: productName,
    timings: { inferenceMs: 0, fallbackMs: 0, toolMs: Math.round(performance.now() - startedAt), engineMs: Math.round(performance.now() - startedAt) },
    session: { ...session, clarification: null, confirmation: null },
  };
}

export function useVoiceAgent(role: Role, persistence?: PersistentVoiceContext): VoiceAgent {
  const demo = useDemo();
  const store = useAgentStore();
  const { health, checking, refresh } = useVoiceHealth();
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [micOn, setMicOn] = useState(false);
  const [error, setError] = useState('');
  const [interim, setInterim] = useState('');
  const [lastReply, setLastReply] = useState<AgentReply | null>(null);
  const level = useRef(0);
  const rec = useRef<ActiveRecording | null>(null);
  const busy = useRef(false);
  const phaseTimer = useRef<number | null>(null);
  const roleRef = useRef(role);
  roleRef.current = role;
  const capture = useRef<{ captureMs?: number; sttModelMs?: number; sttRoundTripMs?: number }>({});
  const [timings, setTimings] = useState<TurnTimings | null>(null);
  const persistentRequest = useRef<{ fingerprint: string; id: string } | null>(null);
  const scope = persistence ? `postgres:${role}:${persistence.userId}` : `demo:${role}`;
  const scopeRef = useRef(scope);

  const prefs = demo.prefs;
  const session = store.session(role);

  /* ------------------------------------------------------------ engines */
  const [browserSpeech, setBrowserSpeech] = useState<boolean | null>(null);
  const [synth, setSynth] = useState(false);
  const [micOk, setMicOk] = useState(true);
  useEffect(() => {
    setBrowserSpeech(Boolean((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition));
    setSynth('speechSynthesis' in window);
    setMicOk(recorderSupported().ok);
  }, []);
  const stt = useMemo(() => chooseStt(prefs.sttEngine, health, browserSpeech, micOk), [prefs.sttEngine, health, browserSpeech, micOk]);
  const tts = useMemo(() => chooseTts(prefs.ttsEngine, health, synth), [prefs.ttsEngine, health, synth]);
  const out = useSpeechOutput(tts);

  useEffect(() => {
    if (scopeRef.current === scope) return;
    out.stop();
    store.clear(role);
    setLastReply(null);
    setInterim('');
    setError('');
    setPhase('idle');
    persistentRequest.current = null;
    scopeRef.current = scope;
  }, [scope, role, store, out]);

  /* ------------------------------------------------------------ the turn */
  const settle = useCallback((next: VoicePhase, holdMs: number, after: VoicePhase) => {
    setPhase(next);
    if (phaseTimer.current) window.clearTimeout(phaseTimer.current);
    phaseTimer.current = window.setTimeout(() => setPhase(after), holdMs);
  }, []);

  const submit = useCallback(
    async (text: string, source: 'voice' | 'typed' | 'tap' = 'typed') => {
      const clean = text.trim();
      if (!clean || busy.current) return;
      busy.current = true;
      out.stop();
      setError('');
      setInterim('');
      store.push(role, { id: nid(), from: 'user', text: clean, at: Date.now(), source: source === 'voice' ? 'voice' : 'typed' });
      const submittedAt = performance.now();
      const audioTimes = source === 'voice' ? capture.current : {};
      capture.current = {};
      const hadConfirmation = Boolean(store.session(role).confirmation);
      setPhase(hadConfirmation && classifyAnswer(clean) === 'yes' ? 'executing' : 'thinking');
      const health0 = health;
      const provider = health0?.llm.ok ? createApiProvider() : null;
      const reason = !health0 ? 'The AI service status is unknown.' : !health0.llm.running ? 'Ollama is not running.' : !health0.llm.modelInstalled ? `The model ${health0.llm.model} is not installed.` : undefined;
      let reply: AgentReply;
      try {
        const currentSession = store.session(role);
        const pendingConfirmation = Boolean(currentSession.confirmation && currentSession.confirmation.expiresAt >= Date.now());
        const explicitPersistentConfirm = persistence && pendingConfirmation && classifyAnswer(clean) === 'yes' && source !== 'voice';
        if (explicitPersistentConfirm && currentSession.confirmation?.tool === 'submit_order') {
          const draft = currentSession.draft;
          const retailerId = persistence.role === 'retailer' ? persistence.scopeId : draft?.retailerId;
          if (!retailerId || !draft?.lines.length) throw new Error('The order draft is incomplete. Please review it again.');
          if (persistence.role === 'retailer' && String(currentSession.confirmation.args.retailerId ?? '') !== retailerId) throw new Error('The retailer order scope changed. Please review the draft again.');
          const payload = {
            retailer_id: retailerId,
            lines: draft.lines.map((line) => ({ product_id: line.productId, quantity: line.qty })).sort((a, b) => a.product_id.localeCompare(b.product_id)),
          };
          const fingerprint = JSON.stringify(payload);
          if (persistentRequest.current?.fingerprint !== fingerprint) persistentRequest.current = { fingerprint, id: crypto.randomUUID() };
          const confirmStarted = performance.now();
          const response = await fetch('/api/local/orders/confirm', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...payload, distributor_id: persistence.distributorId, request_id: persistentRequest.current.id }),
          });
          const result = await response.json().catch(() => ({})) as { order_id?: string; error?: string };
          if (!response.ok || !result.order_id) {
            throw new Error(result.error ?? 'PostgreSQL did not confirm the order. The draft is still available to retry.');
          }
          reply = databaseConfirmationReply(role, currentSession, result.order_id, confirmStarted);
          persistentRequest.current = null;
        } else if (explicitPersistentConfirm && currentSession.confirmation?.tool === 'adjust_stock') {
          if (role !== 'distributor' || persistence.role !== 'distributor') throw new Error('Only a distributor can adjust PostgreSQL inventory.');
          const productId = String(currentSession.confirmation.args.productId ?? '');
          const delta = Number(currentSession.confirmation.args.delta);
          const reason = String(currentSession.confirmation.args.reason ?? 'Stock updated by voice');
          const product = persistence.state.products.find((item) => item.id === productId);
          if (!product || !Number.isInteger(delta) || delta === 0) throw new Error('The confirmed stock adjustment is incomplete. Please review it again.');
          const payload = { distributor_id: persistence.distributorId, product_id: productId, delta, reason };
          const fingerprint = `stock:${JSON.stringify(payload)}`;
          if (persistentRequest.current?.fingerprint !== fingerprint) persistentRequest.current = { fingerprint, id: crypto.randomUUID() };
          const adjustStarted = performance.now();
          const response = await fetch('/api/local/inventory/adjust', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...payload, request_id: persistentRequest.current.id }),
          });
          const result = await response.json().catch(() => ({})) as { on_hand?: number; reserved?: number; error?: string };
          if (!response.ok || result.on_hand === undefined || result.reserved === undefined) {
            throw new Error(result.error ?? 'PostgreSQL did not apply the stock adjustment. The request is safe to retry.');
          }
          reply = databaseStockAdjustmentReply(currentSession, product.name, delta, result.on_hand, result.reserved, adjustStarted);
          persistence.onStockAdjusted?.(productId, result.on_hand, result.reserved);
          persistentRequest.current = null;
        } else {
          const agentState = () => persistence?.state ?? demo.getState();
          reply = await runTurn(role, clean, currentSession, {
          getState: agentState,
          scopeId: persistence?.scopeId,
          run: persistence ? (() => ({ ok: false as const, error: 'Business changes must use the authenticated PostgreSQL endpoint.' })) : demo.run,
          provider,
          fallback: createRuleProvider(agentState),
          unavailableReason: reason,
          isCurrent: () => roleRef.current === role && scopeRef.current === scope,
          allowVoiceConfirm: persistence ? false : demo.prefs.voiceConfirm,
          allowedTools: persistence?.allowedTools,
          }, source);
        }
      } catch (cause) {
        busy.current = false;
        setError(persistence && cause instanceof Error ? cause.message : 'Something went wrong while handling that request. Nothing was changed.');
        settle('error', 2500, 'idle');
        return;
      }
      if (roleRef.current !== role) {
        // The user switched roles while this was running; the engine already refused to act.
        busy.current = false;
        setPhase('idle');
        return;
      }
      setTimings({ ...audioTimes, ...reply.timings, submitToReplyMs: Math.round(performance.now() - submittedAt) });
      store.setSession(role, reply.session);
      store.push(role, {
        id: nid(),
        from: 'agent',
        text: reply.text,
        at: Date.now(),
        reply: { status: reply.status, tool: reply.tool, provider: reply.provider, usedFallback: reply.usedFallback, fallbackReason: reply.fallbackReason, href: reply.href, recordId: reply.recordId, lang: reply.lang },
      });
      setLastReply(reply);
      if (!persistence) demo.logVoice({ role, transcript: clean, intent: reply.tool.replace(/_/g, ' '), outcome: reply.status === 'success' ? `Done · ${reply.recordId ?? ''}`.trim() : reply.status === 'confirm' ? 'Waiting for confirmation' : reply.status === 'clarify' ? 'Needed clarification' : reply.status === 'refused' ? 'Refused (role)' : reply.status === 'error' ? 'Could not do it' : 'Answered' });
      busy.current = false;

      const after: VoicePhase = reply.session.confirmation || reply.session.clarification ? 'awaiting' : 'idle';
      const shouldSpeak = tts.engine !== 'none' && !prefs.muted && (prefs.speakMode === 'always' || (prefs.speakMode === 'voice-only' && source === 'voice'));
      if (reply.status === 'success') setPhase('success');
      else if (reply.status === 'error' || reply.status === 'refused') setPhase('error');
      else setPhase(after);
      if (shouldSpeak) {
        setPhase('speaking');
        await out.speak(reply.speech, ttsLanguage(reply.lang));
      }
      // Only now (after the speech has finished) settle into the resting state.
      if (reply.status === 'success') settle('success', 1600, after);
      else if (reply.status === 'error' || reply.status === 'refused') settle('error', 1800, after);
      else setPhase(after);
    },
    [role, store, demo, health, out, tts.engine, prefs.muted, prefs.speakMode, settle, persistence, scope],
  );

  /* ---------------------------------------------------- browser (cloud) STT */
  const browserLang = prefs.language === 'en-IN' ? 'en-IN' : 'hi-IN';
  const sr = useSpeechRecognition(browserLang, (t) => void submit(t, 'voice'));
  const browserMic = useMicLevel(stt.engine === 'browser' && sr.phase !== 'idle');

  /* ------------------------------------------------------------ local STT */
  const transcribe = useCallback(async () => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    setMicOn(false);
    setPhase('transcribing');
    try {
      const { wav, heardSpeech, durationMs } = await r.stop();
      if (!heardSpeech || durationMs < 300) {
        setError('I did not hear anything. Tap the microphone and speak, or type your request.');
        settle('error', 1800, 'idle');
        return;
      }
      const lang = prefs.language === 'en-IN' ? 'en' : prefs.language === 'hi-IN' ? 'hi' : 'auto';
      const sttStart = performance.now();
      const res = await fetch(`/api/voice/stt?lang=${lang}&engine=${stt.engine === 'local' ? stt.model : 'shruti'}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
      const sttRoundTripMs = Math.round(performance.now() - sttStart);
      const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string; silent?: boolean; ms?: number };
      if (!res.ok) {
        setError(data.error ?? 'Speech recognition failed.');
        settle('error', 2200, 'idle');
        refresh();
        return;
      }
      if (!data.text) {
        setError('I could not make out any words. Please try again, or type your request.');
        settle('error', 1800, 'idle');
        return;
      }
      setInterim(data.text);
      capture.current = { captureMs: Math.round(durationMs), sttModelMs: data.ms, sttRoundTripMs };
      await submit(data.text, 'voice');
    } catch {
      setError('Speech recognition failed. Please try again or type your request.');
      settle('error', 2200, 'idle');
    }
  }, [prefs.language, settle, submit, refresh, stt]);

  const listen = useCallback(() => {
    if (busy.current) return;
    out.stop(); // barge-in: speaking stops as soon as the user wants to talk
    setError('');
    if (stt.engine === 'none') {
      setError(stt.reason);
      return;
    }
    if (stt.engine === 'browser') {
      setPhase('starting');
      sr.start();
      return;
    }
    setPhase('starting');
    startRecording({
      onLevel: (l) => {
        level.current = l;
      },
      onSilence: () => void transcribe(),
    })
      .then((active) => {
        rec.current = active;
        setMicOn(true);
        setPhase('listening');
      })
      .catch((e: unknown) => {
        setPhase('idle');
        setError(e instanceof RecorderError ? e.message : 'The microphone could not be started.');
      });
  }, [out, stt, sr, transcribe]);

  const stopListening = useCallback(() => {
    if (stt.engine === 'browser') {
      sr.stop();
      return;
    }
    if (rec.current) void transcribe();
    else setPhase('idle');
  }, [stt.engine, sr, transcribe]);

  // Browser engine: mirror its real state; surface its errors.
  useEffect(() => {
    if (stt.engine !== 'browser') return;
    if (sr.phase === 'listening') {
      setMicOn(true);
      setPhase('listening');
    } else if (sr.phase === 'idle') {
      setMicOn(false);
      setPhase((p) => (p === 'listening' || p === 'starting' ? 'idle' : p));
    }
  }, [sr.phase, stt.engine]);
  useEffect(() => {
    if (sr.error) {
      setError(sr.error);
      setPhase('idle');
    }
  }, [sr.error]);
  useEffect(() => {
    if (stt.engine === 'browser' && sr.interim) setInterim(sr.interim);
  }, [sr.interim, stt.engine]);

  // Never leave the microphone open.
  useEffect(
    () => () => {
      rec.current?.cancel();
      rec.current = null;
      if (phaseTimer.current) window.clearTimeout(phaseTimer.current);
    },
    [],
  );
  // Leaving the role (or page) cancels any recording.
  useEffect(() => {
    rec.current?.cancel();
    rec.current = null;
    setMicOn(false);
    setPhase('idle');
  }, [role]);

  const speakAgain = useCallback(() => {
    if (lastReply && tts.engine !== 'none') {
      setPhase('speaking');
      void out.speak(lastReply.speech, ttsLanguage(lastReply.lang)).then(() => setPhase(session.confirmation || session.clarification ? 'awaiting' : 'idle'));
    }
  }, [lastReply, tts.engine, out, session.confirmation, session.clarification]);

  const stopSpeaking = useCallback(() => {
    out.stop();
    setPhase(session.confirmation || session.clarification ? 'awaiting' : 'idle');
  }, [out, session.confirmation, session.clarification]);

  const pending: VoiceAgent['pending'] = session.confirmation
    ? { kind: 'confirm', text: session.confirmation.summary }
    : session.clarification
      ? { kind: 'clarify', text: session.clarification.question, options: session.clarification.options }
      : null;

  // Render-level truth: if audio is playing, we are speaking.
  const shownPhase: VoicePhase = out.speaking ? 'speaking' : phase;

  return {
    phase: shownPhase,
    level: stt.engine === 'browser' ? browserMic.level : level,
    micOn,
    messages: store.chat(role),
    lastReply,
    interim,
    error: error || (stt.engine === 'browser' && sr.error ? SPEECH_ERRORS[sr.error] ?? sr.error : ''),
    stt,
    tts,
    health,
    healthChecking: checking,
    refreshHealth: refresh,
    ttsNote: out.note,
    listen,
    stopListening,
    submit,
    speakAgain,
    stopSpeaking,
    clearConversation: () => {
      out.stop();
      store.clear(role);
      setLastReply(null);
      setInterim('');
      setPhase('idle');
    },
    dismissError: () => {
      setError('');
      sr.clearError();
    },
    pending,
    speaking: out.speaking,
    timings,
    ttsTimings: out.lastTts,
  };
}
