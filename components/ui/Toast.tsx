'use client';

import { AnimatePresence, m } from 'motion/react';
import { AlertTriangle, Check, Info, X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { popover } from '../../lib/motion';

type Tone = 'success' | 'info' | 'error';
interface ToastItem {
  id: number;
  tone: Tone;
  title: string;
  detail?: string;
}
interface ToastApi {
  push: (t: Omit<ToastItem, 'id'>) => void;
  success: (title: string, detail?: string) => void;
  error: (title: string, detail?: string) => void;
  info: (title: string, detail?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setItems((cur) => cur.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (t: Omit<ToastItem, 'id'>) => {
      const id = ++seq.current;
      setItems((cur) => [...cur.slice(-2), { ...t, id }]);
      window.setTimeout(() => dismiss(id), t.tone === 'error' ? 7000 : 4200);
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(
    () => ({
      push,
      success: (title, detail) => push({ tone: 'success', title, detail }),
      error: (title, detail) => push({ tone: 'error', title, detail }),
      info: (title, detail) => push({ tone: 'info', title, detail }),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" role="region" aria-label="Notifications" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((t) => (
            <m.div
              key={t.id}
              layout
              variants={popover}
              initial="hidden"
              animate="show"
              exit="exit"
              className={`toast toast-${t.tone}`}
              role={t.tone === 'error' ? 'alert' : 'status'}
            >
              <span className="toast-icon" aria-hidden>
                {t.tone === 'success' ? <Check size={15} /> : t.tone === 'error' ? <AlertTriangle size={15} /> : <Info size={15} />}
              </span>
              <div className="toast-body">
                <b>{t.title}</b>
                {t.detail && <span>{t.detail}</span>}
              </div>
              <button className="toast-close" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>
                <X size={14} />
              </button>
            </m.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
