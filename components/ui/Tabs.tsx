'use client';

import { useLayoutEffect, useRef, useState } from 'react';

interface Tab<T extends string> {
  id: T;
  label: string;
  count?: number;
}

/** Segmented tabs with a sliding indicator (CSS transform only). */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: Tab<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [bar, setBar] = useState({ x: 0, w: 0, ready: false });

  useLayoutEffect(() => {
    const measure = () => {
      const el = refs.current[value];
      if (el) setBar({ x: el.offsetLeft, w: el.offsetWidth, ready: true });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [value, tabs.length]);

  return (
    <div className="tabs" role="tablist" aria-label={label}>
      <span className="tabs-bar" style={{ transform: `translateX(${bar.x}px)`, width: bar.w, opacity: bar.ready ? 1 : 0 }} aria-hidden />
      {tabs.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[t.id] = el;
          }}
          role="tab"
          aria-selected={value === t.id}
          className={value === t.id ? 'is-active' : ''}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {t.count !== undefined && <i>{t.count}</i>}
        </button>
      ))}
    </div>
  );
}
