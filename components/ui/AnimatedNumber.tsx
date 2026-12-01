'use client';

import { animate, useMotionValue, useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';

interface Props {
  value: number;
  format?: (n: number) => string;
  className?: string;
}

/**
 * Counts to a new value over ~600ms. Writes straight to the DOM so React does not
 * re-render every frame. Static for reduced-motion users; the first paint is the real value.
 */
export function AnimatedNumber({ value, format = (n) => String(Math.round(n)), className }: Props) {
  const reduce = useReducedMotion();
  const node = useRef<HTMLSpanElement>(null);
  const mv = useMotionValue(value);
  const first = useRef(true);

  useEffect(() => {
    const write = (n: number) => {
      if (node.current) node.current.textContent = format(n);
    };
    if (reduce || first.current) {
      first.current = false;
      mv.set(value);
      write(value);
      return;
    }
    const controls = animate(mv, value, { duration: 0.6, ease: [0.22, 1, 0.36, 1], onUpdate: write });
    return () => controls.stop();
    // format is intentionally excluded: callers pass inline functions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce]);

  return (
    <span ref={node} className={`num ${className ?? ''}`}>
      {format(value)}
    </span>
  );
}
