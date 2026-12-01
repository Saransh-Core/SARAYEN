import type { Transition, Variants } from 'motion/react';

/** One easing curve and a few durations — the whole motion language. */
export const EASE = [0.22, 1, 0.36, 1] as const;
export const DUR = { fast: 0.16, base: 0.26, slow: 0.42 } as const;

export const tFast: Transition = { duration: DUR.fast, ease: EASE };
export const tBase: Transition = { duration: DUR.base, ease: EASE };
export const tSlow: Transition = { duration: DUR.slow, ease: EASE };
export const springSoft: Transition = { type: 'spring', stiffness: 380, damping: 34, mass: 0.8 };

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: tSlow },
};

export const stagger = (gap = 0.045, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: gap, delayChildren: delay } },
});

export const popover: Variants = {
  hidden: { opacity: 0, y: -6, scale: 0.97 },
  show: { opacity: 1, y: 0, scale: 1, transition: tFast },
  exit: { opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12, ease: EASE } },
};

export const overlay: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: DUR.base } },
  exit: { opacity: 0, transition: { duration: 0.18 } },
};

export const dialog: Variants = {
  hidden: { opacity: 0, y: 18, scale: 0.98 },
  show: { opacity: 1, y: 0, scale: 1, transition: tBase },
  exit: { opacity: 0, y: 10, scale: 0.99, transition: { duration: 0.16, ease: EASE } },
};

export const drawerRight: Variants = {
  hidden: { x: '100%' },
  show: { x: 0, transition: { duration: 0.36, ease: EASE } },
  exit: { x: '100%', transition: { duration: 0.24, ease: EASE } },
};

export const drawerLeft: Variants = {
  hidden: { x: '-100%' },
  show: { x: 0, transition: { duration: 0.36, ease: EASE } },
  exit: { x: '-100%', transition: { duration: 0.24, ease: EASE } },
};
