'use client';

import { AnimatePresence, m } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { popover } from '../../lib/motion';

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
  label: string;
  className?: string;
}

/** Animated dropdown. Closes on outside click and Escape; focus returns to the trigger. */
export function Popover({ open, onClose, trigger, children, align = 'end', label, className = '' }: PopoverProps) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        root.current?.querySelector<HTMLElement>('[data-popover-trigger]')?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  return (
    <div className={`popover-root ${className}`} ref={root}>
      {trigger}
      <AnimatePresence>
        {open && (
          <m.div className={`popover popover-${align}`} role="dialog" aria-label={label} variants={popover} initial="hidden" animate="show" exit="exit">
            {children}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
