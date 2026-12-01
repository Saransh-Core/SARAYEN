'use client';

import { m } from 'motion/react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold';

interface Common {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
  iconAfter?: ReactNode;
  loading?: boolean;
  className?: string;
  children?: ReactNode;
}

type ButtonProps = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children' | 'onDrag' | 'onDragStart' | 'onDragEnd' | 'onAnimationStart'> & { href?: undefined };
type LinkProps = Common & { href: string; disabled?: boolean; 'aria-label'?: string; onClick?: () => void };

export function Button(props: ButtonProps | LinkProps) {
  const { variant = 'secondary', size = 'md', icon, iconAfter, loading, className = '', children } = props;
  const cls = `btn btn-${variant} btn-${size} ${className}`;
  const inner = (
    <>
      {loading ? <Loader2 size={16} className="spin" aria-hidden /> : icon}
      {children && <span>{children}</span>}
      {iconAfter}
    </>
  );
  if (props.href !== undefined) {
    return (
      <Link href={props.href} className={cls} aria-label={props['aria-label']} onClick={props.onClick} aria-disabled={props.disabled || undefined}>
        {inner}
      </Link>
    );
  }
  const { variant: _v, size: _s, icon: _i, iconAfter: _ia, loading: _l, className: _c, children: _ch, href: _h, disabled, type = 'button', ...rest } = props;
  return (
    <m.button whileTap={disabled || loading ? undefined : { scale: 0.97 }} transition={{ duration: 0.1 }} className={cls} disabled={disabled || loading} type={type} {...rest}>
      {inner}
    </m.button>
  );
}

export function IconButton({ label, children, className = '', ...rest }: { label: string; children: ReactNode; className?: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children'>) {
  return (
    <button type="button" aria-label={label} title={label} className={`icon-btn ${className}`} {...rest}>
      {children}
    </button>
  );
}
