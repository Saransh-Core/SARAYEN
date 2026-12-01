'use client';

import { m } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { fadeUp, stagger } from '../../lib/motion';
import { AnimatedNumber } from './AnimatedNumber';

export function PageHeader({ eyebrow, title, detail, actions, tag }: { eyebrow: string; title: ReactNode; detail?: ReactNode; actions?: ReactNode; tag?: ReactNode }) {
  return (
    <m.header className="page-header" variants={fadeUp} initial="hidden" animate="show">
      <div>
        <div className="eyebrow">
          {eyebrow}
          {tag}
        </div>
        <h1 className="display">{title}</h1>
        {detail && <p className="lede">{detail}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </m.header>
  );
}

export function Page({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`page ${className}`}>{children}</div>;
}

/** Staggers its direct children in. */
export function Stagger({ children, className = '', gap = 0.05, as = 'div' }: { children: ReactNode; className?: string; gap?: number; as?: 'div' | 'ul' }) {
  const Comp = as === 'ul' ? m.ul : m.div;
  return (
    <Comp className={className} variants={stagger(gap)} initial="hidden" animate="show">
      {children}
    </Comp>
  );
}

export function Item({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <m.div className={className} variants={fadeUp}>
      {children}
    </m.div>
  );
}

export function Panel({ title, eyebrow, action, children, className = '', flush = false }: { title?: ReactNode; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <m.section className={`panel ${className}`} variants={fadeUp} initial="hidden" animate="show">
      {(title || action) && (
        <div className="panel-head">
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            {title && <h2 className="panel-title">{title}</h2>}
          </div>
          {action}
        </div>
      )}
      <div className={flush ? 'panel-body flush' : 'panel-body'}>{children}</div>
    </m.section>
  );
}

export function Metric({ icon, label, value, format, note, up, tone }: { icon: ReactNode; label: string; value: number; format?: (n: number) => string; note?: string; up?: boolean; tone?: 'default' | 'warn' }) {
  return (
    <m.article className={`metric ${tone === 'warn' ? 'metric-warn' : ''}`} variants={fadeUp} whileHover={{ y: -2 }} transition={{ duration: 0.2 }}>
      <div className="metric-top">
        <span>{label}</span>
        <span className="metric-icon" aria-hidden>
          {icon}
        </span>
      </div>
      <AnimatedNumber value={value} format={format} className="metric-value" />
      {note && (
        <small className="metric-note">
          {up && <ArrowUpRight size={12} aria-hidden />}
          {note}
        </small>
      )}
    </m.article>
  );
}

export function DemoNote({ children }: { children: ReactNode }) {
  return <div className="demo-note">{children}</div>;
}
