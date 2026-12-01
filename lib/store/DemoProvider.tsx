'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Result } from '../domain/actions';
import { createSeedState, DEMO_STATE_VERSION } from '../domain/seed';
import type { Cart, DemoState, VoiceActivity } from '../domain/types';

const STORE_KEY = 'sutr.demo.v' + DEMO_STATE_VERSION;
const PREFS_KEY = 'sutr.prefs.v1';

export type VoiceLanguage = 'auto' | 'hi-IN' | 'en-IN';

export interface Prefs {
  /** Speak responses automatically after a voice request. (Legacy; superseded by speakMode.) */
  autoSpeak: boolean;
  /** Speech-recognition language. "auto" lets the local model detect Hindi/Hinglish/English. */
  language: VoiceLanguage;
  sttEngine: 'auto' | 'local' | 'whisper' | 'browser';
  ttsEngine: 'auto' | 'piper' | 'browser';
  /** voice-only: speak replies to spoken requests; always: also for typed requests. */
  speakMode: 'off' | 'voice-only' | 'always';
  /** Mute spoken replies without changing the mode. */
  muted: boolean;
  /** Let a spoken "yes" confirm changes. Off by default: speech recognition can mishear. */
  voiceConfirm: boolean;
  /** Show the desktop cursor halo. */
  cursorHalo: boolean;
}

const DEFAULT_PREFS: Prefs = { autoSpeak: false, language: 'auto', sttEngine: 'auto', ttsEngine: 'auto', speakMode: 'voice-only', muted: false, voiceConfirm: false, cursorHalo: true };

/** A cart prepared elsewhere (voice, offers) and handed to the order screen. Never an order. */
export interface Draft {
  cart: Cart;
  retailerId?: string;
  source: 'voice' | 'offer';
}

interface DemoContextValue {
  state: DemoState;
  /** Always the latest state, even inside async callbacks (React state can be a render behind). */
  getState: () => DemoState;
  /** False until session storage has been read; pages show skeletons until then. */
  ready: boolean;
  run: (fn: (s: DemoState) => Result) => Result;
  reset: () => void;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  logVoice: (a: Omit<VoiceActivity, 'id' | 'at'>) => void;
}

const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(() => createSeedState());
  const ref = useRef(state);
  const [ready, setReady] = useState(false);
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoState;
        if (parsed.version === DEMO_STATE_VERSION) {
          ref.current = parsed;
          setState(parsed);
        }
      }
      const p = localStorage.getItem(PREFS_KEY);
      if (p) setPrefsState({ ...DEFAULT_PREFS, ...(JSON.parse(p) as Partial<Prefs>) });
    } catch {
      /* Storage can be blocked (private mode). The demo still works in memory. */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, [state, ready]);

  const run = useCallback((fn: (s: DemoState) => Result): Result => {
    const result = fn(ref.current);
    if (result.ok) {
      ref.current = result.state;
      setState(result.state);
    }
    return result;
  }, []);

  const reset = useCallback(() => {
    const fresh = createSeedState();
    ref.current = fresh;
    setState(fresh);
    setDraft(null);
  }, []);

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...p };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const logVoice = useCallback((a: Omit<VoiceActivity, 'id' | 'at'>) => {
    const entry: VoiceActivity = { ...a, id: `V-${Date.now()}`, at: new Date().toISOString() };
    const prev = ref.current;
    const last = prev.voiceActivity[0];
    if (last && last.transcript === entry.transcript && last.outcome === entry.outcome) return;
    const next = { ...prev, voiceActivity: [entry, ...prev.voiceActivity].slice(0, 8) };
    ref.current = next;
    setState(next);
  }, []);

  const value = useMemo(
    () => ({ state, getState: () => ref.current, ready, run, reset, prefs, setPrefs, draft, setDraft, logVoice }),
    [state, ready, run, reset, prefs, setPrefs, draft, logVoice],
  );
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (!ctx) throw new Error('useDemo must be used inside DemoProvider');
  return ctx;
}
