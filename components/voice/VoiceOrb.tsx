'use client';

import { useReducedMotion } from 'motion/react';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';

/** Mirrors the real voice-engine phase. 'listening' is only ever passed while the microphone is open. */
export type OrbState = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'awaiting' | 'executing' | 'speaking' | 'success' | 'error';

/** Collapses the engine phases into the few visual behaviours the artwork has. */
export function orbLook(s: OrbState): 'idle' | 'listening' | 'processing' | 'waiting' | 'speaking' | 'success' | 'error' {
  if (s === 'transcribing' || s === 'thinking' || s === 'executing') return 'processing';
  if (s === 'awaiting') return 'waiting';
  return s;
}

// The 3D scene (three.js + react-three-fiber) is a separate chunk, fetched only when needed.
const Scene = dynamic(() => import('./VoiceOrbScene'), { ssr: false });

function canUseWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function lowPower(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return Boolean(nav.connection?.saveData) || (nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory ?? 8) <= 2;
}

/**
 * The Sutr voice orb. A CSS/SVG orb is always rendered (it is the static fallback and
 * the loading state). When WebGL is available, motion is allowed and the device is not
 * low-power, a lazy-loaded three.js orb fades in on top. The visual state mirrors the
 * REAL state: it only looks "active" while the microphone is actually on.
 */
export function VoiceOrb({ state, level, label }: { state: OrbState; level: MutableRefObject<number>; label: string }) {
  const reduce = useReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  const [use3D, setUse3D] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [visible, setVisible] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);

  useEffect(() => {
    if (reduce) {
      setUse3D(false);
      return;
    }
    setUse3D(canUseWebGL() && !lowPower());
  }, [reduce]);

  // Pause rendering when off-screen or in a background tab.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Drive the CSS fallback from the real mic level while listening.
  useEffect(() => {
    const el = wrap.current;
    if (!el || reduce) return;
    if (state !== 'listening') {
      el.style.setProperty('--level', '0');
      return;
    }
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      smooth += (level.current - smooth) * 0.2;
      el.style.setProperty('--level', smooth.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [state, level, reduce]);

  return (
    <div ref={wrap} className={`orb orb-${orbLook(state)} orb-phase-${state} ${sceneReady ? 'has-3d' : ''}`} role="img" aria-label={label} data-3d={use3D ? 'on' : 'off'}>
      <div className="orb-fallback" aria-hidden>
        <span className="orb-halo" />
        <span className="orb-ring r1" />
        <span className="orb-ring r2" />
        <span className="orb-core" />
      </div>
      {use3D && <Scene state={state} level={level} active={visible && tabVisible} onReady={() => setSceneReady(true)} />}
    </div>
  );
}
