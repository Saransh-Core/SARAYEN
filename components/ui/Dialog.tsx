'use client';

import { AnimatePresence, m } from 'motion/react';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dialog, drawerLeft, drawerRight, overlay } from '../../lib/motion';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** modal = centred, drawer = right sheet, drawer-left = mobile navigation */
  variant?: 'modal' | 'drawer' | 'drawer-left';
  size?: 'sm' | 'md' | 'lg';
  hideTitle?: boolean;
}

/**
 * Accessible dialog: portal, focus trap, Escape to close, scroll lock, focus restore.
 */
export function Dialog({ open, onClose, title, eyebrow, children, footer, variant = 'modal', size = 'md', hideTitle }: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const a = items[0];
      const z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      lastFocus.current?.focus?.();
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;
  const variants = variant === 'drawer' ? drawerRight : variant === 'drawer-left' ? drawerLeft : dialog;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={`dialog-root dialog-${variant}`}>
          <m.div className="dialog-scrim" variants={overlay} initial="hidden" animate="show" exit="exit" onClick={onClose} />
          <m.div
            ref={panelRef}
            className={`dialog-panel dialog-${size}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            variants={variants}
            initial="hidden"
            animate="show"
            exit="exit"
          >
            <header className="dialog-head">
              <div>
                {eyebrow && <div className="eyebrow">{eyebrow}</div>}
                <h2 id={titleId} className={hideTitle ? 'sr-only' : 'dialog-title'}>
                  {title}
                </h2>
              </div>
              <button className="icon-btn" aria-label={`Close ${title}`} onClick={onClose}>
                <X size={18} />
              </button>
            </header>
            <div className="dialog-body">{children}</div>
            {footer && <footer className="dialog-foot">{footer}</footer>}
          </m.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
