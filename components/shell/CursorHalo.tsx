'use client';

import { useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { useDemo } from '../../lib/store/DemoProvider';

const INTERACTIVE = 'a,button,[role="button"],[role="tab"],input,select,textarea,label,summary';

/**
 * A soft ring that trails the pointer and grows over interactive elements.
 * Additive: the native cursor stays. Fine pointers only, off for reduced motion.
 */
export function CursorHalo() {
  const { prefs } = useDemo();
  const reduce = useReducedMotion();
  const ring = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduce || !prefs.cursorHalo) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const el = ring.current;
    if (!el) return;
    let x = -100;
    let y = -100;
    let tx = x;
    let ty = y;
    let raf = 0;
    const tick = () => {
      x += (tx - x) * 0.22;
      y += (ty - y) * 0.22;
      el.style.transform = `translate3d(${x - 16}px, ${y - 16}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      tx = e.clientX;
      ty = e.clientY;
      el.dataset.on = '1';
      const hot = (e.target as Element | null)?.closest(INTERACTIVE);
      el.dataset.hot = hot ? '1' : '0';
    };
    const leave = () => {
      el.dataset.on = '0';
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', leave);
    };
  }, [reduce, prefs.cursorHalo]);

  return <div ref={ring} className="cursor-halo" aria-hidden data-on="0" data-hot="0" />;
}
