'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Real microphone amplitude (0–1) while `active`. The stream is opened only when
 * listening starts and every track is stopped when it ends — nothing is recorded or stored.
 * If the stream cannot be opened the orb falls back to a calm breathing motion.
 */
export function useMicLevel(active: boolean) {
  const level = useRef(0);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!active) {
      level.current = 0;
      setLive(false);
      return;
    }
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let raf = 0;
    let cancelled = false;

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        if (cancelled) return;
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new AC();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        setLive(true);
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          level.current = Math.min(1, rms * 4.5);
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setLive(false);
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
      level.current = 0;
      setLive(false);
    };
  }, [active]);

  return { level, live };
}
