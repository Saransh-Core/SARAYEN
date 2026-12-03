'use client';

import { m, useReducedMotion } from 'motion/react';

/**
 * The SUTR mark. "Sutr" means thread: one continuous thread connecting godown to gali,
 * framed in Deep Charcoal (#202725), Industrial Green (#23483D), Warm White (#F2F0E9), and Safety Orange (#E58A35).
 */
export function LogoMark({ size = 36, animate = false }: { size?: number; animate?: boolean }) {
  const reduce = useReducedMotion();
  const draw = animate && !reduce;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="SUTR" className="logo-mark">
      <rect width="48" height="48" rx="8" fill="#23483D" />
      <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="7.25" fill="none" stroke="#A5AAA5" strokeOpacity="0.4" strokeWidth="1.25" />
      <m.path
        d="M32.5 14.5c-2.4-2-6-2.8-9-1.9-3.4 1-5.2 3.5-4.4 6.1.9 2.9 4.2 3.7 7.3 4.5 3.3.9 6.3 1.9 6.9 4.8.6 3-1.8 5.6-5.6 6.2-3.2.5-6.6-.4-9-2.5"
        fill="none"
        stroke="#F2F0E9"
        strokeWidth="2.8"
        strokeLinecap="round"
        initial={draw ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      />
      <circle cx="32.5" cy="14.5" r="2.7" fill="#E58A35" />
      <circle cx="18.7" cy="31.7" r="2.2" fill="#397D78" />
    </svg>
  );
}

export function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <span className={`wordmark ${light ? 'on-dark' : ''}`}>
      <span className="wordmark-name">SUTR</span>
      <span className="wordmark-sub">Godown to Gali</span>
    </span>
  );
}
