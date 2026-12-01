'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => RecognitionLike;

function getCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const SPEECH_ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in your browser’s site settings, or type your request instead.',
  'service-not-allowed': 'This browser is not allowing speech recognition. Type your request instead.',
  'no-speech': 'I did not hear anything. Tap the microphone and speak, or type your request.',
  'audio-capture': 'No microphone was found. Connect one, or type your request.',
  network: 'Speech recognition needs an internet connection in this browser. Type your request instead.',
  'language-not-supported': 'This browser cannot recognise that language. Try the other language or type your request.',
};

export type ListenPhase = 'idle' | 'starting' | 'listening';

/**
 * Thin, honest wrapper over the browser's Web Speech API.
 *  - `supported` is null until we have checked on the client (avoids hydration mismatch).
 *  - `phase === 'listening'` only after the browser reports the microphone actually started.
 */
export function useSpeechRecognition(lang: string, onFinal: (text: string) => void) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<ListenPhase>('idle');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<RecognitionLike | null>(null);
  const finalRef = useRef('');
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  useEffect(() => {
    setSupported(getCtor() !== null);
    return () => rec.current?.abort();
  }, []);

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) {
      setError('Voice input is not available in this browser. Type your request instead — Chrome, Edge and Safari support speech.');
      return;
    }
    setError('');
    setInterim('');
    finalRef.current = '';
    const r = new Ctor();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    r.onstart = () => setPhase('listening');
    r.onresult = (e) => {
      let interimText = '';
      let finalText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interimText += res[0].transcript;
      }
      if (finalText) finalRef.current = (finalRef.current + ' ' + finalText).trim();
      setInterim((finalRef.current + ' ' + interimText).trim());
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      setError(SPEECH_ERRORS[e.error] ?? `Speech recognition stopped (${e.error}). Try again or type your request.`);
    };
    r.onend = () => {
      setPhase('idle');
      rec.current = null;
      const text = finalRef.current.trim();
      finalRef.current = '';
      setInterim('');
      if (text) onFinalRef.current(text);
    };
    rec.current = r;
    setPhase('starting');
    try {
      r.start();
    } catch {
      setPhase('idle');
      setError('Could not start the microphone. Try again in a moment.');
    }
  }, [lang]);

  return { supported, phase, interim, error, clearError: () => setError(''), start, stop };
}
