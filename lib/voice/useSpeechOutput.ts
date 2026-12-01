'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TtsChoice } from './engines';

type Lang = 'hi' | 'en';

function pickVoice(lang: Lang): SpeechSynthesisVoice | undefined {
  // Only on-device voices: some browsers also list cloud voices that would send the text away.
  const voices = window.speechSynthesis.getVoices().filter((v) => v.localService);
  const code = lang === 'hi' ? 'hi-IN' : 'en-IN';
  const preferred = lang === 'hi' ? ['Lekha', 'Kiyara'] : ['Rishi', 'Aman', 'Tara'];
  return voices.find((v) => preferred.some((n) => v.name.includes(n)) && v.lang.replace('_', '-') === code) ?? voices.find((v) => v.lang.replace('_', '-') === code) ?? voices.find((v) => v.lang.startsWith(lang));
}

/**
 * Speech output through the chosen engine. `speak` resolves when playback ENDS (or is stopped),
 * so the UI shows "speaking" only while sound is actually playing. Playback is interruptible.
 */
export function useSpeechOutput(choice: TtsChoice) {
  const [speaking, setSpeaking] = useState(false);
  const [note, setNote] = useState('');
  /** Timing of the last Piper reply: model synthesis time (service) and full round trip (browser). */
  const [lastTts, setLastTts] = useState<{ genMs?: number; roundTripMs: number } | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const abort = useRef<AbortController | null>(null);
  const token = useRef(0);

  const stop = useCallback(() => {
    token.current++;
    abort.current?.abort();
    if (audio.current) {
      audio.current.pause();
      audio.current.src = '';
      audio.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  useEffect(() => stop, [stop]);

  const speakBrowser = useCallback(
    (text: string, lang: Lang, mine: number) =>
      new Promise<void>((resolve) => {
        if (!('speechSynthesis' in window)) return resolve();
        const synth = window.speechSynthesis;
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
        const v = pickVoice(lang);
        if (v) u.voice = v;
        u.rate = 0.98;
        u.onstart = () => token.current === mine && setSpeaking(true);
        u.onend = () => resolve();
        u.onerror = () => resolve();
        synth.speak(u);
      }),
    [],
  );

  const speak = useCallback(
    async (text: string, lang: Lang): Promise<void> => {
      if (choice.engine === 'none' || !text.trim()) return;
      stop();
      const mine = ++token.current;
      setNote('');
      try {
        if (choice.engine === 'piper') {
          const ctl = new AbortController();
          abort.current = ctl;
          let blob: Blob | null = null;
          try {
            const t0 = performance.now();
            const res = await fetch('/api/voice/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang }), signal: ctl.signal });
            if (res.ok) {
              blob = await res.blob();
              const gen = res.headers.get('X-Sutr-TTS-Ms');
              setLastTts({ genMs: gen === null ? undefined : Number(gen), roundTripMs: Math.round(performance.now() - t0) });
            }
          } catch {
            if (ctl.signal.aborted) return;
          }
          if (token.current !== mine) return;
          if (blob) {
            const el = new Audio(URL.createObjectURL(blob));
            audio.current = el;
            await new Promise<void>((resolve) => {
              el.onplaying = () => token.current === mine && setSpeaking(true);
              el.onended = () => resolve();
              el.onerror = () => resolve();
              el.play().catch(() => resolve());
            });
            URL.revokeObjectURL(el.src);
            return;
          }
          // Piper failed: say so and fall back to the system voice if there is one.
          setNote('The local voice (Piper) did not answer, so the system voice was used.');
          if (!('speechSynthesis' in window)) return;
        }
        await speakBrowser(text, lang, mine);
      } finally {
        if (token.current === mine) setSpeaking(false);
      }
    },
    [choice.engine, speakBrowser, stop],
  );

  return { speaking, speak, stop, note, lastTts, available: choice.engine !== 'none' };
}
